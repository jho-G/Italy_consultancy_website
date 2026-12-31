-- Functions and triggers behind the portals: registration, uploads, file
-- access, notifications, and daily jobs.

-- ============================================================================
-- 1. Registration, staff names, and case rules
-- ============================================================================

CREATE TABLE app_private.student_number_counters (
  year integer PRIMARY KEY,
  last_number integer NOT NULL
);
ALTER TABLE app_private.student_number_counters ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION app_private.next_student_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_year integer := extract(year FROM now() AT TIME ZONE 'Africa/Addis_Ababa');
  v_number integer;
BEGIN
  IF NOT app_private.has_permission('students.create') THEN
    RAISE EXCEPTION 'Missing students.create permission' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO app_private.student_number_counters AS c (year, last_number)
  VALUES (v_year, 1)
  ON CONFLICT (year) DO UPDATE SET last_number = c.last_number + 1
  RETURNING c.last_number INTO v_number;
  RETURN format('ITA-%s-%s', v_year, lpad(v_number::text, greatest(4, length(v_number::text)), '0'));
END;
$$;
GRANT EXECUTE ON FUNCTION app_private.next_student_number() TO app_staff;

-- Names only, so every officer can see who a colleague is without reading profiles.
CREATE FUNCTION app_private.staff_directory()
RETURNS TABLE (id uuid, full_name text, is_active boolean, role_keys text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id, p.full_name, p.is_active,
    coalesce(array_agg(r.key ORDER BY r.key) FILTER (WHERE r.key IS NOT NULL), '{}')
  FROM public.profiles AS p
  LEFT JOIN public.user_roles AS ur ON ur.user_id = p.id
  LEFT JOIN public.roles AS r ON r.id = ur.role_id
  WHERE p.kind = 'staff' AND (SELECT app_private.is_active_staff())
  GROUP BY p.id
  ORDER BY p.full_name;
$$;
GRANT EXECUTE ON FUNCTION app_private.staff_directory() TO app_staff;

-- RLS lets students.update or students.complete touch the row; this trigger
-- keeps each permission to its own columns (FR-014).
CREATE FUNCTION app_private.enforce_student_update_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_case_columns text[] := ARRAY['case_status', 'completed_at', 'completed_by', 'updated_at'];
BEGIN
  IF current_user <> 'app_staff' THEN
    RETURN NEW;
  END IF;
  IF NEW.case_status IS DISTINCT FROM OLD.case_status THEN
    IF NOT (SELECT app_private.has_permission('students.complete')) THEN
      RAISE EXCEPTION 'Missing students.complete permission' USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.completed_at := CASE WHEN NEW.case_status = 'completed' THEN now() END;
    NEW.completed_by := CASE WHEN NEW.case_status = 'completed' THEN app_private.current_app_user_id() END;
  END IF;
  IF (to_jsonb(NEW) - v_case_columns) IS DISTINCT FROM (to_jsonb(OLD) - v_case_columns)
     AND NOT (SELECT app_private.has_permission('students.update')) THEN
    RAISE EXCEPTION 'Missing students.update permission' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.student_number IS DISTINCT FROM OLD.student_number
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id THEN
    RAISE EXCEPTION 'Student number and profile cannot be changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER students_update_permissions
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION app_private.enforce_student_update_permissions();

-- An active student keeps at least one responsible employee (BR-002).
CREATE FUNCTION app_private.keep_one_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.unassigned_at IS NULL AND NEW.unassigned_at IS NOT NULL THEN
    -- Lock the student so two removals cannot both see the other as remaining.
    PERFORM 1 FROM public.students AS s
    WHERE s.id = NEW.student_id AND s.case_status = 'active' FOR NO KEY UPDATE;
    IF FOUND AND NOT EXISTS (
      SELECT 1 FROM public.student_assignments AS sa
      WHERE sa.student_id = NEW.student_id AND sa.id <> NEW.id AND sa.unassigned_at IS NULL
    ) THEN
      RAISE EXCEPTION 'An active student needs at least one assigned employee' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER student_assignments_keep_one
  BEFORE UPDATE OF unassigned_at ON public.student_assignments
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_one_assignment();

CREATE FUNCTION app_private.student_set_language(p_language text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.profiles SET preferred_language = p_language
  WHERE id = app_private.current_app_user_id() AND kind = 'student' AND is_active;
$$;
GRANT EXECUTE ON FUNCTION app_private.student_set_language(text) TO app_student;

-- ============================================================================
-- 2. What a student may see of an application, in one place
-- ============================================================================

-- NULL means the student must not see the application at all (FR-031).
CREATE FUNCTION app_private.visible_application_status(p_status text, p_mode text, p_release_result boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_mode = 'hidden' THEN NULL
    WHEN p_mode = 'auto'
      AND p_status IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit') THEN NULL
    WHEN NOT p_release_result AND p_status IN ('accepted', 'rejected') THEN 'under_review'
    ELSE p_status
  END;
$$;

-- Decision letters also wait for the result, or they would reveal it.
CREATE FUNCTION app_private.letter_is_visible(p_kind text, p_visible_status text, p_release_result boolean, p_release_letters boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_visible_status IS NOT NULL AND p_release_letters
    AND (p_release_result OR p_kind NOT IN ('acceptance_letter', 'rejection_letter'));
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_applications()
RETURNS TABLE (
  application_id uuid,
  academic_year_label text,
  university_name text,
  course_name text,
  external_ref text,
  visible_status text,
  submitted_on date,
  decision_on date,
  files jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    a.id,
    ay.label,
    CASE WHEN av.hide_university THEN NULL ELSE u.name END,
    CASE WHEN av.hide_course THEN NULL ELSE c.name END,
    CASE WHEN av.hide_reference THEN NULL ELSE a.external_ref END,
    vs.status,
    a.submitted_on,
    CASE WHEN av.release_result THEN a.decision_on END,
    coalesce((
      -- File names may contain a hidden university, so only the kind is returned.
      SELECT jsonb_agg(
        jsonb_build_object('id', af.id, 'file_kind', af.file_kind, 'uploaded_at', af.uploaded_at)
        ORDER BY af.uploaded_at DESC
      )
      FROM public.application_files AS af
      WHERE af.application_id = a.id
        AND app_private.letter_is_visible(af.file_kind, vs.status, av.release_result, av.release_letters)
    ), '[]'::jsonb)
  FROM public.applications AS a
  JOIN public.application_visibility AS av ON av.application_id = a.id
  JOIN public.academic_years AS ay ON ay.id = a.academic_year_id
  JOIN public.universities AS u ON u.id = a.university_id
  JOIN public.courses AS c ON c.id = a.course_id
  CROSS JOIN LATERAL (
    SELECT app_private.visible_application_status(a.status, av.visibility_mode, av.release_result) AS status
  ) AS vs
  WHERE a.student_id = (SELECT app_private.current_student_id())
    AND vs.status IS NOT NULL
  ORDER BY a.created_at DESC;
$$;

-- ============================================================================
-- 3. Files: one list of every stored file, one gate, one resolver
-- ============================================================================

-- Internal only: every stored file with its owner and whether the student may open it.
CREATE FUNCTION app_private.stored_files()
RETURNS TABLE (kind text, id uuid, student_id uuid, bucket text, path text, filename text, student_filename text, student_visible boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'document', dv.id, dv.student_id, dv.storage_bucket, dv.storage_path, dv.original_filename, dv.original_filename, true
  FROM public.document_versions AS dv WHERE dv.purged_at IS NULL
  UNION ALL
  SELECT 'letter', af.id, af.student_id, af.storage_bucket, af.storage_path, af.original_filename,
    af.file_kind || CASE af.mime_type WHEN 'application/pdf' THEN '.pdf' WHEN 'image/png' THEN '.png' ELSE '.jpg' END,
    app_private.letter_is_visible(
      af.file_kind,
      app_private.visible_application_status(a.status, av.visibility_mode, av.release_result),
      av.release_result, av.release_letters
    )
  FROM public.application_files AS af
  JOIN public.applications AS a ON a.id = af.application_id
  JOIN public.application_visibility AS av ON av.application_id = a.id
  UNION ALL
  SELECT 'pre_enrolment', pe.id, pe.student_id, pe.supporting_storage_bucket, pe.supporting_storage_path,
    'pre_enrolment.pdf', 'pre_enrolment.pdf', pe.visible
  FROM public.pre_enrolments AS pe WHERE pe.supporting_storage_path IS NOT NULL
  UNION ALL
  SELECT 'summary', ss.id, ss.student_id, ss.storage_bucket, ss.storage_path, ss.original_filename, ss.original_filename,
    ss.status = 'released'
  FROM public.student_summaries AS ss
  UNION ALL
  SELECT 'appointment', va.id, va.student_id, va.confirmation_bucket, va.confirmation_path,
    'appointment.pdf', 'appointment.pdf', va.released
  FROM public.visa_appointments AS va WHERE va.confirmation_path IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.can_read_file(p_bucket text, p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM app_private.stored_files() AS f
    WHERE f.bucket = p_bucket AND f.path = p_path
      AND (
        ((SELECT app_private.is_active_staff()) AND app_private.can_access_student(f.student_id))
        OR (f.student_visible AND f.student_id = (SELECT app_private.current_student_id()))
      )
  );
$$;

-- Turns a file id into a storage path, only after the gate passes. Staff
-- downloads and refusals are audited in the same call (BR-016).
CREATE FUNCTION app_private.resolve_file(p_kind text, p_id uuid)
RETURNS TABLE (bucket text, path text, filename text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_file RECORD;
  v_staff boolean := app_private.is_active_staff();
  v_allowed boolean;
BEGIN
  SELECT * INTO v_file FROM app_private.stored_files() AS f WHERE f.kind = p_kind AND f.id = p_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_allowed := app_private.can_read_file(v_file.bucket, v_file.path);
  IF v_staff OR NOT v_allowed THEN
    INSERT INTO public.audit_log (actor_id, action, table_name, record_id, metadata)
    VALUES (
      app_private.current_app_user_id(),
      CASE WHEN v_allowed THEN 'file_download' ELSE 'access_denied' END,
      p_kind, p_id::text, jsonb_build_object('student_id', v_file.student_id)
    );
  END IF;
  IF v_allowed THEN
    RETURN QUERY SELECT v_file.bucket, v_file.path, CASE WHEN v_staff THEN v_file.filename ELSE v_file.student_filename END;
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION app_private.resolve_file(text, uuid) TO app_staff, app_student;

-- Records an uploaded file for a student or an officer acting for them.
CREATE FUNCTION app_private.submit_document_version(
  p_document_id uuid, p_bucket text, p_path text, p_filename text,
  p_mime text, p_size integer, p_pages integer, p_sha256 text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc RECORD;
  v_user uuid := app_private.current_app_user_id();
  v_is_owner boolean;
  v_version uuid;
BEGIN
  SELECT sd.id, sd.student_id, s.case_status INTO v_doc
  FROM public.student_documents AS sd
  JOIN public.students AS s ON s.id = sd.student_id
  WHERE sd.id = p_document_id
  FOR UPDATE OF sd;

  v_is_owner := coalesce(v_doc.student_id = app_private.current_student_id(), false);
  IF v_doc.id IS NULL OR NOT (
    v_is_owner
    OR (app_private.has_permission('documents.upload_for_student') AND app_private.can_access_student(v_doc.student_id))
  ) THEN
    RAISE EXCEPTION 'Not allowed to upload to this document' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_doc.case_status <> 'active' THEN
    RAISE EXCEPTION 'The student case is not active' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT starts_with(p_path, v_doc.student_id || '/' || v_doc.id || '/') THEN
    RAISE EXCEPTION 'Unexpected storage path' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.document_versions (
    student_document_id, student_id, version_no, storage_bucket, storage_path, original_filename,
    mime_type, size_bytes, page_count, sha256, uploaded_by, uploaded_on_behalf
  )
  SELECT v_doc.id, v_doc.student_id, coalesce(max(dv.version_no), 0) + 1, p_bucket, p_path, p_filename,
    p_mime, p_size, p_pages, p_sha256, v_user, NOT v_is_owner
  FROM public.document_versions AS dv WHERE dv.student_document_id = v_doc.id
  RETURNING id INTO v_version;

  UPDATE public.student_documents SET current_version_id = v_version, status = 'under_review' WHERE id = v_doc.id;

  INSERT INTO public.tasks (student_id, assigned_to, task_type, title, dedupe_key, created_by)
  SELECT v_doc.student_id, o.staff_id, 'review_document', 'Review document',
    'review_document:' || v_version || ':' || coalesce(o.staff_id::text, 'none'), v_user
  FROM app_private.responsible_staff(v_doc.student_id, 'document', NULL) AS o (staff_id)
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN v_version;
END;
$$;
GRANT EXECUTE ON FUNCTION app_private.submit_document_version(uuid, text, text, text, text, integer, integer, text) TO app_staff, app_student;

-- Preferred officer if still active, else active assignees for the
-- responsibility, else one NULL row so the task still appears unassigned.
CREATE FUNCTION app_private.responsible_staff(p_student_id uuid, p_responsibility text, p_preferred uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY SELECT p.id FROM public.profiles AS p WHERE p.id = p_preferred AND p.is_active;
  IF FOUND THEN RETURN; END IF;
  RETURN QUERY
    SELECT sa.staff_id FROM public.student_assignments AS sa
    JOIN public.profiles AS p ON p.id = sa.staff_id AND p.is_active
    WHERE sa.student_id = p_student_id AND sa.responsibility = p_responsibility AND sa.unassigned_at IS NULL;
  IF FOUND THEN RETURN; END IF;
  RETURN NEXT NULL::uuid;
END;
$$;

-- ============================================================================
-- 4. Notifications: written only by these triggers, with ids and never names
--    (FR-044, FR-045, BR-013)
-- ============================================================================

CREATE FUNCTION app_private.enqueue_event(p_recipient uuid, p_event text, p_params jsonb, p_email boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notifications (recipient_id, event_key, params)
  SELECT p.id, p_event, p_params FROM public.profiles AS p WHERE p.id = p_recipient AND p.is_active;
  IF FOUND AND p_email THEN
    INSERT INTO public.email_outbox (recipient_id, recipient_email, template_key)
    SELECT p.id, p.email, p_event FROM public.profiles AS p WHERE p.id = p_recipient;
  END IF;
END;
$$;

CREATE FUNCTION app_private.notify_student(p_student_id uuid, p_event text, p_params jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.enqueue_event(s.profile_id, p_event, p_params, true)
  FROM public.students AS s WHERE s.id = p_student_id;
$$;

CREATE FUNCTION app_private.on_document_reviewed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'under_review' AND NEW.status <> 'under_review' THEN
    UPDATE public.tasks SET status = 'done', completed_at = now()
    WHERE status IN ('open', 'in_progress')
      AND (starts_with(dedupe_key, 'review_document:' || OLD.current_version_id || ':')
        OR starts_with(dedupe_key, 'overdue_document_review:' || OLD.current_version_id || ':'));
  END IF;
  IF NEW.status IN ('approved', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM app_private.notify_student(NEW.student_id, 'document_' || NEW.status, jsonb_build_object('document_id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER student_documents_reviewed
  AFTER UPDATE OF status ON public.student_documents
  FOR EACH ROW EXECUTE FUNCTION app_private.on_document_reviewed();

-- Compares what the student could see before and after. An unreleased decision
-- changes nothing visible, so it sends nothing.
CREATE FUNCTION app_private.on_application_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app RECORD;
  v_vis RECORD;
  v_old text;
  v_new text;
BEGIN
  IF TG_TABLE_NAME = 'applications' THEN
    SELECT * INTO v_vis FROM public.application_visibility WHERE application_id = NEW.id;
    IF TG_OP = 'UPDATE' THEN
      v_old := app_private.visible_application_status(OLD.status, v_vis.visibility_mode, v_vis.release_result);
    END IF;
    v_new := app_private.visible_application_status(NEW.status, v_vis.visibility_mode, v_vis.release_result);
    IF v_new IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
      PERFORM app_private.notify_student(NEW.student_id, 'application_updated', jsonb_build_object('application_id', NEW.id));
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO v_app FROM public.applications WHERE id = NEW.application_id;
  v_old := app_private.visible_application_status(v_app.status, OLD.visibility_mode, OLD.release_result);
  v_new := app_private.visible_application_status(v_app.status, NEW.visibility_mode, NEW.release_result);
  IF v_new IS NOT NULL AND v_new IS DISTINCT FROM v_old THEN
    PERFORM app_private.notify_student(v_app.student_id, 'application_updated', jsonb_build_object('application_id', v_app.id));
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.application_files AS af
    WHERE af.application_id = v_app.id
      AND app_private.letter_is_visible(af.file_kind, v_new, NEW.release_result, NEW.release_letters)
      AND NOT app_private.letter_is_visible(af.file_kind, v_old, OLD.release_result, OLD.release_letters)
  ) THEN
    PERFORM app_private.notify_student(v_app.student_id, 'letter_released', jsonb_build_object('application_id', v_app.id));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER applications_notify
  AFTER INSERT OR UPDATE OF status ON public.applications
  FOR EACH ROW EXECUTE FUNCTION app_private.on_application_notify();
CREATE TRIGGER application_visibility_notify
  AFTER UPDATE ON public.application_visibility
  FOR EACH ROW EXECUTE FUNCTION app_private.on_application_notify();

CREATE FUNCTION app_private.on_letter_added()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT f.student_visible FROM app_private.stored_files() AS f WHERE f.kind = 'letter' AND f.id = NEW.id) THEN
    PERFORM app_private.notify_student(NEW.student_id, 'letter_released', jsonb_build_object('application_id', NEW.application_id));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER application_files_notify
  AFTER INSERT ON public.application_files
  FOR EACH ROW EXECUTE FUNCTION app_private.on_letter_added();

-- Shared by the tables that have a simple visible/released switch.
CREATE FUNCTION app_private.on_released_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_flag text := TG_ARGV[1];
  v_internal text[] := ARRAY['updated_at', 'assigned_officer', 'notes', 'external_ref', 'appeal_notes', 'owner_id', 'completion_notes', 'sort_order'];
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := '{}'::jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
  END IF;
  IF v_new ->> v_flag IN ('true', 'released') AND (v_new - v_internal) IS DISTINCT FROM (v_old - v_internal) THEN
    PERFORM app_private.notify_student(NEW.student_id, TG_ARGV[0], jsonb_build_object('id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scholarship_cases_notify AFTER INSERT OR UPDATE ON public.scholarship_cases
  FOR EACH ROW EXECUTE FUNCTION app_private.on_released_row_change('scholarship_updated', 'visible');
CREATE TRIGGER pre_enrolments_notify AFTER INSERT OR UPDATE ON public.pre_enrolments
  FOR EACH ROW EXECUTE FUNCTION app_private.on_released_row_change('pre_enrolment_updated', 'visible');
CREATE TRIGGER visa_appointments_notify AFTER INSERT OR UPDATE ON public.visa_appointments
  FOR EACH ROW EXECUTE FUNCTION app_private.on_released_row_change('appointment_updated', 'released');
CREATE TRIGGER student_summaries_notify AFTER INSERT OR UPDATE ON public.student_summaries
  FOR EACH ROW EXECUTE FUNCTION app_private.on_released_row_change('summary_released', 'status');
CREATE TRIGGER arrival_checklist_items_notify AFTER INSERT OR UPDATE ON public.arrival_checklist_items
  FOR EACH ROW EXECUTE FUNCTION app_private.on_released_row_change('arrival_updated', 'visible');

CREATE FUNCTION app_private.on_staff_work_assigned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'student_assignments' THEN
    PERFORM app_private.enqueue_event(NEW.staff_id, 'student_assigned', jsonb_build_object('student_id', NEW.student_id), false);
  ELSIF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM app_private.current_app_user_id()
    AND (TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to) THEN
    PERFORM app_private.enqueue_event(NEW.assigned_to, 'task_assigned', jsonb_build_object('task_id', NEW.id), false);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER student_assignments_notify AFTER INSERT ON public.student_assignments
  FOR EACH ROW EXECUTE FUNCTION app_private.on_staff_work_assigned();
CREATE TRIGGER tasks_notify AFTER INSERT OR UPDATE OF assigned_to ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION app_private.on_staff_work_assigned();

-- ============================================================================
-- 5. Jobs (app_jobs has no table access, only these functions)
-- ============================================================================

ALTER TABLE public.email_outbox ADD COLUMN last_attempt_at timestamptz;

CREATE FUNCTION app_private.claim_emails(p_limit integer)
RETURNS TABLE (id uuid, recipient_email text, template_key text, language text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.email_outbox AS e
  SET status = 'sending', attempts = e.attempts + 1, last_attempt_at = now()
  FROM (
    SELECT q.id FROM public.email_outbox AS q
    WHERE q.attempts < 5 AND q.scheduled_for <= now()
      AND (q.status IN ('pending', 'failed')
        -- A worker that stopped halfway leaves "sending" behind.
        OR (q.status = 'sending' AND q.last_attempt_at < now() - interval '15 minutes'))
    ORDER BY q.scheduled_for LIMIT p_limit FOR UPDATE SKIP LOCKED
  ) AS due
  WHERE e.id = due.id
  RETURNING e.id, e.recipient_email, e.template_key,
    coalesce((SELECT p.preferred_language FROM public.profiles AS p WHERE p.id = e.recipient_id), 'en');
$$;

CREATE FUNCTION app_private.finish_email(p_id uuid, p_provider_id text, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.email_outbox SET
    status = CASE WHEN p_error IS NULL THEN 'sent' ELSE 'failed' END,
    sent_at = CASE WHEN p_error IS NULL THEN now() END,
    provider_message_id = p_provider_id,
    last_error = left(p_error, 500),
    scheduled_for = CASE WHEN p_error IS NULL THEN scheduled_for ELSE now() + interval '10 minutes' * attempts END
  WHERE id = p_id;
$$;

-- Monday to Friday count as working days.
CREATE FUNCTION app_private.working_days_between(p_from date, p_to date)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT count(*)::integer FROM generate_series(p_from + 1, p_to, interval '1 day') AS d WHERE extract(isodow FROM d) < 6;
$$;

CREATE FUNCTION app_private.run_daily_jobs(p_today date DEFAULT (now() AT TIME ZONE 'Africa/Addis_Ababa')::date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_applications integer;
  v_scholarships integer;
  v_reviews integer;
  v_appointments integer := 0;
  v_row RECORD;
BEGIN
  INSERT INTO public.tasks (student_id, assigned_to, task_type, title, priority, due_at, dedupe_key)
  SELECT a.student_id, o.staff_id, 'application_deadline_soon', 'Application deadline soon', 'high',
    ci.deadline::timestamp AT TIME ZONE 'Africa/Addis_Ababa',
    'application_deadline:' || a.id || ':' || ci.deadline || ':' || coalesce(o.staff_id::text, 'none')
  FROM public.applications AS a
  JOIN public.students AS s ON s.id = a.student_id AND s.case_status = 'active'
  JOIN public.course_intakes AS ci ON ci.id = a.course_intake_id
  CROSS JOIN LATERAL app_private.responsible_staff(a.student_id, 'admission', a.assigned_officer) AS o (staff_id)
  WHERE a.status IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit')
    AND ci.deadline BETWEEN p_today AND p_today + 14
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS v_applications = ROW_COUNT;

  INSERT INTO public.tasks (student_id, assigned_to, task_type, title, priority, due_at, dedupe_key)
  SELECT sc.student_id, o.staff_id, 'scholarship_deadline_soon', 'Scholarship deadline soon', 'high',
    sp.deadline::timestamp AT TIME ZONE 'Africa/Addis_Ababa',
    'scholarship_deadline:' || sc.id || ':' || sp.deadline || ':' || coalesce(o.staff_id::text, 'none')
  FROM public.scholarship_cases AS sc
  JOIN public.students AS s ON s.id = sc.student_id AND s.case_status = 'active'
  JOIN public.scholarship_programs AS sp ON sp.id = sc.program_id
  CROSS JOIN LATERAL app_private.responsible_staff(sc.student_id, 'scholarship', sc.assigned_officer) AS o (staff_id)
  WHERE sc.status IN ('not_started', 'checking_requirements', 'waiting_for_documents', 'preparing', 'ready_to_submit')
    AND sp.deadline BETWEEN p_today AND p_today + 14
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS v_scholarships = ROW_COUNT;

  INSERT INTO public.tasks (student_id, assigned_to, task_type, title, priority, dedupe_key)
  SELECT sd.student_id, o.staff_id, 'overdue_document_review', 'Overdue document review', 'urgent',
    'overdue_document_review:' || dv.id || ':' || coalesce(o.staff_id::text, 'none')
  FROM public.student_documents AS sd
  JOIN public.document_versions AS dv ON dv.id = sd.current_version_id
  CROSS JOIN LATERAL app_private.responsible_staff(sd.student_id, 'document', NULL) AS o (staff_id)
  WHERE sd.status = 'under_review'
    AND app_private.working_days_between((dv.uploaded_at AT TIME ZONE 'Africa/Addis_Ababa')::date, p_today) > 2
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS v_reviews = ROW_COUNT;

  FOR v_row IN
    INSERT INTO public.tasks (student_id, assigned_to, task_type, title, due_at, dedupe_key)
    SELECT va.student_id, o.staff_id, 'appointment_reminder', 'Embassy appointment soon', va.appointment_at,
      'appointment_reminder:' || va.id || ':' || va.appointment_at::date
    FROM public.visa_appointments AS va
    CROSS JOIN LATERAL (
      SELECT r.staff_id FROM app_private.responsible_staff(va.student_id, 'visa', va.assigned_officer) AS r (staff_id) LIMIT 1
    ) AS o
    WHERE va.status IN ('obtained', 'rescheduled')
      AND (va.appointment_at AT TIME ZONE 'Africa/Addis_Ababa')::date BETWEEN p_today AND p_today + 3
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING student_id, split_part(dedupe_key, ':', 2)::uuid AS appointment_id
  LOOP
    v_appointments := v_appointments + 1;
    -- The student is reminded only about details already released to them.
    IF (SELECT va.released FROM public.visa_appointments AS va WHERE va.id = v_row.appointment_id) THEN
      PERFORM app_private.notify_student(v_row.student_id, 'appointment_reminder', jsonb_build_object('id', v_row.appointment_id));
    END IF;
  END LOOP;

  DELETE FROM app_auth.login_attempts WHERE attempted_at < now() - interval '30 days';
  DELETE FROM app_auth.mfa_sessions WHERE expires_at < now();

  RETURN jsonb_build_object('application_tasks', v_applications, 'scholarship_tasks', v_scholarships,
    'overdue_review_tasks', v_reviews, 'appointment_reminders', v_appointments);
END;
$$;

-- Uploads older than 24 hours that no record points to. Dynamic SQL because
-- the storage schema does not exist in a database-only environment.
CREATE FUNCTION app_private.orphaned_storage_objects(p_bucket text)
RETURNS SETOF text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY EXECUTE
    'SELECT o.name FROM storage.objects AS o
     WHERE o.bucket_id = $1 AND o.created_at < now() - interval ''24 hours''
       AND NOT EXISTS (SELECT 1 FROM app_private.stored_files() AS f WHERE f.bucket = o.bucket_id AND f.path = o.name)
     LIMIT 500' USING p_bucket;
END;
$$;

GRANT EXECUTE ON FUNCTION
  app_private.claim_emails(integer),
  app_private.finish_email(uuid, text, text),
  app_private.run_daily_jobs(date),
  app_private.orphaned_storage_objects(text)
TO app_jobs;
