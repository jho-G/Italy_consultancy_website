-- Stage 6: Row-Level Security policies, least-privilege grants, file access
-- gate, and visibility-enforcing student read functions
-- (SRS v2.2 FR-006, FR-007, FR-031, FR-040, FR-051, FR-052, BR-003, BR-004,
-- BR-009, NFR-002, NFR-004, NFR-016).

-- ============================================================================
-- 1. Authorization helpers in app_private (non-exposed schema)
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = (SELECT app_private.current_app_user_id())
      AND p.kind = 'staff'
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_active_student()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = (SELECT app_private.current_app_user_id())
      AND p.kind = 'student'
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION app_private.current_student_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.id
  FROM public.students AS s
  JOIN public.profiles AS p ON p.id = s.profile_id
  WHERE p.id = (SELECT app_private.current_app_user_id())
    AND p.kind = 'student'
    AND p.is_active = true;
$$;

CREATE OR REPLACE FUNCTION app_private.has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    JOIN public.user_roles AS ur ON ur.user_id = p.id
    JOIN public.role_permissions AS rp ON rp.role_id = ur.role_id
    JOIN public.permissions AS perm ON perm.id = rp.permission_id
    WHERE p.id = (SELECT app_private.current_app_user_id())
      AND p.kind = 'staff'
      AND p.is_active = true
      AND perm.key = p_permission
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    (SELECT app_private.has_permission('students.view_all'))
    OR (
      (SELECT app_private.has_permission('students.view_assigned'))
      AND EXISTS (
        SELECT 1
        FROM public.student_assignments AS sa
        WHERE sa.student_id = p_student_id
          AND sa.staff_id = (SELECT app_private.current_app_user_id())
          AND sa.unassigned_at IS NULL
      )
    )
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_read_application_as_staff(p_application_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.applications AS a
    WHERE a.id = p_application_id
      AND app_private.can_access_student(a.student_id)
  );
$$;

-- Central gate checked before generating any 5-minute signed Storage URL (NFR-004).
CREATE OR REPLACE FUNCTION app_private.can_read_file(p_bucket text, p_path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_student_id uuid;
  v_is_staff boolean;
  v_is_student boolean;
  v_own_student_id uuid;
BEGIN
  IF (SELECT app_private.current_app_user_id()) IS NULL THEN
    RETURN false;
  END IF;

  v_is_staff := (SELECT app_private.is_active_staff());
  v_is_student := (SELECT app_private.is_active_student());

  IF NOT v_is_staff AND NOT v_is_student THEN
    RETURN false;
  END IF;

  IF v_is_student THEN
    v_own_student_id := (SELECT app_private.current_student_id());
    IF v_own_student_id IS NULL THEN
      RETURN false;
    END IF;
  END IF;

  -- 1. Student document versions
  SELECT dv.student_id INTO v_student_id
  FROM public.document_versions AS dv
  WHERE dv.storage_bucket = p_bucket
    AND dv.storage_path = p_path
    AND dv.purged_at IS NULL;

  IF FOUND THEN
    RETURN CASE
      WHEN v_is_staff THEN app_private.can_access_student(v_student_id)
      ELSE v_student_id = v_own_student_id
    END;
  END IF;

  -- 2. Application decision / eligibility letters
  IF v_is_staff THEN
    SELECT af.student_id INTO v_student_id
    FROM public.application_files AS af
    WHERE af.storage_bucket = p_bucket AND af.storage_path = p_path;
    IF FOUND THEN
      RETURN app_private.can_access_student(v_student_id);
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.application_files AS af
      JOIN public.applications AS a ON a.id = af.application_id
      JOIN public.application_visibility AS av ON av.application_id = a.id
      WHERE af.storage_bucket = p_bucket
        AND af.storage_path = p_path
        AND af.student_id = v_own_student_id
        AND av.visibility_mode <> 'hidden'
        AND av.release_letters = true
        AND (
          av.visibility_mode = 'released'
          OR a.status NOT IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit')
        )
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- 3. Pre-enrolment supporting document
  IF v_is_staff THEN
    SELECT pe.student_id INTO v_student_id
    FROM public.pre_enrolments AS pe
    WHERE pe.supporting_storage_bucket = p_bucket
      AND pe.supporting_storage_path = p_path;
    IF FOUND THEN
      RETURN app_private.can_access_student(v_student_id);
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.pre_enrolments AS pe
      WHERE pe.supporting_storage_bucket = p_bucket
        AND pe.supporting_storage_path = p_path
        AND pe.student_id = v_own_student_id
        AND pe.visible = true
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- 4. Final summaries
  IF v_is_staff THEN
    SELECT ss.student_id INTO v_student_id
    FROM public.student_summaries AS ss
    WHERE ss.storage_bucket = p_bucket AND ss.storage_path = p_path;
    IF FOUND THEN
      RETURN app_private.can_access_student(v_student_id);
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.student_summaries AS ss
      WHERE ss.storage_bucket = p_bucket
        AND ss.storage_path = p_path
        AND ss.student_id = v_own_student_id
        AND ss.status = 'released'
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- 5. Embassy appointment confirmation
  IF v_is_staff THEN
    SELECT va.student_id INTO v_student_id
    FROM public.visa_appointments AS va
    WHERE va.confirmation_bucket = p_bucket AND va.confirmation_path = p_path;
    IF FOUND THEN
      RETURN app_private.can_access_student(v_student_id);
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.visa_appointments AS va
      WHERE va.confirmation_bucket = p_bucket
        AND va.confirmation_path = p_path
        AND va.student_id = v_own_student_id
        AND va.released = true
    ) THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

-- Dedicated audit writer for server-logged events (file_download, access_denied).
CREATE OR REPLACE FUNCTION app_private.log_audit_event(
  p_action text,
  p_table_name text DEFAULT NULL,
  p_record_id text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT app_private.is_active_staff()) THEN
    RAISE EXCEPTION 'Only active staff sessions can write operational audit events'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.audit_log (actor_id, action, table_name, record_id, metadata)
  VALUES (
    (SELECT app_private.current_app_user_id()),
    p_action,
    p_table_name,
    p_record_id,
    coalesce(p_metadata, '{}'::jsonb) - ARRAY['password_hash', 'encrypted_secret', 'token_hash', 'code_hash']
  );
END;
$$;

-- Enforce separate summaries.release permission when releasing a summary (FR-040).
-- Uses SECURITY INVOKER so `current_user` reflects the active role (e.g. app_staff).
CREATE OR REPLACE FUNCTION app_private.enforce_summary_release_permission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'app_staff'
     AND NEW.status = 'released'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'released')
     AND NOT (SELECT app_private.has_permission('summaries.release')) THEN
    RAISE EXCEPTION 'Missing summaries.release permission'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_summary_release_permission() FROM PUBLIC;

CREATE TRIGGER student_summaries_release_permission
  BEFORE INSERT OR UPDATE OF status ON public.student_summaries
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_summary_release_permission();

-- ============================================================================
-- 2. Visibility-enforcing Student Portal read functions (app_student ONLY)
-- Students have ZERO direct table access on any internal table (BR-004).
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.student_visible_profile()
RETURNS TABLE (
  student_id uuid,
  student_number text,
  full_name text,
  email text,
  phone text,
  preferred_language text,
  degree_level text,
  field_of_study text,
  intake text,
  case_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    s.id,
    s.student_number,
    p.full_name,
    p.email,
    s.phone,
    p.preferred_language,
    s.degree_level,
    s.field_of_study,
    s.intake,
    s.case_status
  FROM public.students AS s
  JOIN public.profiles AS p ON p.id = s.profile_id
  WHERE p.id = (SELECT app_private.current_app_user_id())
    AND p.kind = 'student'
    AND p.is_active = true;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_documents()
RETURNS TABLE (
  student_document_id uuid,
  document_key text,
  custom_label text,
  is_required boolean,
  allowed_format text,
  max_size_bytes integer,
  status text,
  needs_recognition boolean,
  current_version_id uuid,
  current_version_no integer,
  current_filename text,
  rejection_reason_key text,
  rejection_note text,
  recognition_steps jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    sd.id,
    dt.key,
    sd.custom_label,
    sd.is_required,
    sd.allowed_format,
    sd.max_size_bytes,
    sd.status,
    sd.needs_recognition,
    sd.current_version_id,
    dv.version_no,
    dv.original_filename,
    CASE WHEN sd.status = 'rejected' THEN latest_rev.reason_key ELSE NULL END,
    CASE WHEN sd.status = 'rejected' THEN latest_rev.note ELSE NULL END,
    coalesce(steps.items, '[]'::jsonb)
  FROM public.student_documents AS sd
  LEFT JOIN public.document_types AS dt ON dt.id = sd.document_type_id
  LEFT JOIN public.document_versions AS dv ON dv.id = sd.current_version_id
  LEFT JOIN LATERAL (
    SELECT dr.reason_key, dr.note
    FROM public.document_reviews AS dr
    WHERE dr.document_version_id = sd.current_version_id
      AND dr.decision = 'rejected'
    ORDER BY dr.reviewed_at DESC
    LIMIT 1
  ) AS latest_rev ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(
      jsonb_build_object(
        'step_key', cs.step_key,
        'status', cs.status,
        'completed_on', cs.completed_on
      ) ORDER BY cs.sort_order
    ) AS items
    FROM public.credential_steps AS cs
    WHERE cs.student_document_id = sd.id
  ) AS steps ON true
  WHERE sd.student_id = (SELECT app_private.current_student_id())
  ORDER BY sd.sort_order, sd.created_at;
$$;

CREATE OR REPLACE FUNCTION app_private.student_hidden_preparation_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::integer
  FROM public.applications AS a
  JOIN public.application_visibility AS av ON av.application_id = a.id
  WHERE a.student_id = (SELECT app_private.current_student_id())
    AND av.visibility_mode = 'auto'
    AND a.status IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit');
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
    CASE
      WHEN NOT av.release_result AND a.status IN ('accepted', 'rejected') THEN 'under_review'
      ELSE a.status
    END,
    a.submitted_on,
    CASE WHEN av.release_result THEN a.decision_on ELSE NULL END,
    CASE
      WHEN av.release_letters THEN coalesce(af_agg.items, '[]'::jsonb)
      ELSE '[]'::jsonb
    END
  FROM public.applications AS a
  JOIN public.application_visibility AS av ON av.application_id = a.id
  JOIN public.academic_years AS ay ON ay.id = a.academic_year_id
  JOIN public.universities AS u ON u.id = a.university_id
  JOIN public.courses AS c ON c.id = a.course_id
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', af.id,
        'file_kind', af.file_kind,
        'original_filename', af.original_filename,
        'storage_bucket', af.storage_bucket,
        'storage_path', af.storage_path,
        'uploaded_at', af.uploaded_at
      ) ORDER BY af.uploaded_at DESC
    ) AS items
    FROM public.application_files AS af
    WHERE af.application_id = a.id
  ) AS af_agg ON true
  WHERE a.student_id = (SELECT app_private.current_student_id())
    AND av.visibility_mode <> 'hidden'
    AND (
      av.visibility_mode = 'released'
      OR a.status NOT IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit')
    )
  ORDER BY a.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_scholarships()
RETURNS TABLE (
  case_id uuid,
  authority_name text,
  program_name text,
  academic_year_label text,
  status text,
  submitted_on date,
  ranking_position text,
  result_notes text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    sc.id,
    sa.name,
    sp.name,
    ay.label,
    sc.status,
    sc.submitted_on,
    sc.ranking_position,
    sc.result_notes
  FROM public.scholarship_cases AS sc
  JOIN public.scholarship_programs AS sp ON sp.id = sc.program_id
  JOIN public.scholarship_authorities AS sa ON sa.id = sp.authority_id
  JOIN public.academic_years AS ay ON ay.id = sp.academic_year_id
  WHERE sc.student_id = (SELECT app_private.current_student_id())
    AND sc.visible = true
  ORDER BY sc.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_pre_enrolment()
RETURNS TABLE (
  pre_enrolment_id uuid,
  status text,
  universitaly_ref text,
  submitted_on date,
  validated_on date,
  additional_request text,
  student_note text,
  supporting_storage_bucket text,
  supporting_storage_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    pe.id,
    pe.status,
    pe.universitaly_ref,
    pe.submitted_on,
    pe.validated_on,
    pe.additional_request,
    pe.student_note,
    pe.supporting_storage_bucket,
    pe.supporting_storage_path
  FROM public.pre_enrolments AS pe
  WHERE pe.student_id = (SELECT app_private.current_student_id())
    AND pe.visible = true
  ORDER BY pe.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_appointments()
RETURNS TABLE (
  appointment_id uuid,
  status text,
  embassy text,
  appointment_at timestamptz,
  location text,
  reference text,
  instructions text,
  confirmation_bucket text,
  confirmation_path text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    va.id,
    va.status,
    va.embassy,
    va.appointment_at,
    va.location,
    va.reference,
    va.instructions,
    va.confirmation_bucket,
    va.confirmation_path
  FROM public.visa_appointments AS va
  WHERE va.student_id = (SELECT app_private.current_student_id())
    AND va.released = true
  ORDER BY va.appointment_at DESC NULLS LAST;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_summaries()
RETURNS TABLE (
  summary_id uuid,
  version_no integer,
  original_filename text,
  storage_bucket text,
  storage_path text,
  released_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    ss.id,
    ss.version_no,
    ss.original_filename,
    ss.storage_bucket,
    ss.storage_path,
    ss.released_at
  FROM public.student_summaries AS ss
  WHERE ss.student_id = (SELECT app_private.current_student_id())
    AND ss.status = 'released'
  ORDER BY ss.version_no DESC;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_arrival_checklist()
RETURNS TABLE (
  item_id uuid,
  item_key text,
  title text,
  instructions text,
  status text,
  due_on date,
  completed_on date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    aci.id,
    aci.item_key,
    aci.title,
    aci.instructions,
    aci.status,
    aci.due_on,
    aci.completed_on
  FROM public.arrival_checklist_items AS aci
  WHERE aci.student_id = (SELECT app_private.current_student_id())
    AND aci.visible = true
  ORDER BY aci.sort_order, aci.created_at;
$$;

CREATE OR REPLACE FUNCTION app_private.student_visible_notifications()
RETURNS TABLE (
  notification_id uuid,
  event_key text,
  params jsonb,
  read_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT n.id, n.event_key, n.params, n.read_at, n.created_at
  FROM public.notifications AS n
  WHERE n.recipient_id = (SELECT app_private.current_app_user_id())
    AND (SELECT app_private.is_active_student())
  ORDER BY n.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION app_private.student_mark_notification_read(p_notification_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF NOT (SELECT app_private.is_active_student()) THEN
    RETURN false;
  END IF;

  UPDATE public.notifications AS n
  SET read_at = coalesce(n.read_at, now())
  WHERE n.id = p_notification_id
    AND n.recipient_id = (SELECT app_private.current_app_user_id());

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- Lock down function EXECUTE grants explicitly.
REVOKE ALL ON FUNCTION app_private.is_active_staff() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.is_active_student() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.current_student_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.has_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.can_access_student(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.can_read_application_as_staff(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.can_read_file(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.log_audit_event(text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_documents() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_hidden_preparation_count() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_applications() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_scholarships() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_pre_enrolment() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_appointments() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_summaries() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_arrival_checklist() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_visible_notifications() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.student_mark_notification_read(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_private.is_active_staff() TO app_staff, app_student;
GRANT EXECUTE ON FUNCTION app_private.is_active_student() TO app_staff, app_student;
GRANT EXECUTE ON FUNCTION app_private.current_student_id() TO app_staff, app_student;
GRANT EXECUTE ON FUNCTION app_private.has_permission(text) TO app_staff;
GRANT EXECUTE ON FUNCTION app_private.can_access_student(uuid) TO app_staff;
GRANT EXECUTE ON FUNCTION app_private.can_read_application_as_staff(uuid) TO app_staff;
GRANT EXECUTE ON FUNCTION app_private.can_read_file(text, text) TO app_staff, app_student;
GRANT EXECUTE ON FUNCTION app_private.log_audit_event(text, text, text, jsonb) TO app_staff;

GRANT EXECUTE ON FUNCTION app_private.student_visible_profile() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_documents() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_hidden_preparation_count() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_applications() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_scholarships() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_pre_enrolment() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_appointments() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_summaries() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_arrival_checklist() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_visible_notifications() TO app_student;
GRANT EXECUTE ON FUNCTION app_private.student_mark_notification_read(uuid) TO app_student;

-- ============================================================================
-- 3. Least-privilege table grants for app_staff (app_student gets NONE!)
-- ============================================================================

GRANT SELECT, INSERT, UPDATE ON
  public.profiles,
  public.students,
  public.student_assignments,
  public.document_types,
  public.student_documents,
  public.document_versions,
  public.credential_step_templates,
  public.credential_steps,
  public.academic_years,
  public.universities,
  public.courses,
  public.course_intakes,
  public.applications,
  public.application_visibility,
  public.scholarship_authorities,
  public.scholarship_programs,
  public.scholarship_cases,
  public.pre_enrolments,
  public.student_summaries,
  public.visa_appointments,
  public.arrival_checklist_items,
  public.tasks,
  public.app_settings,
  public.ops_backup_log
TO app_staff;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.roles,
  public.permissions,
  public.role_permissions,
  public.user_roles
TO app_staff;

GRANT SELECT, INSERT ON
  public.document_reviews,
  public.application_files
TO app_staff;

GRANT SELECT, UPDATE ON
  public.notifications
TO app_staff;

GRANT SELECT ON
  public.application_status_history,
  public.audit_log
TO app_staff;

-- ============================================================================
-- 4. RLS policies for app_staff (wrapped in SELECT for initPlan performance)
-- ============================================================================

-- profiles
CREATE POLICY profiles_staff_select ON public.profiles
  FOR SELECT TO app_staff
  USING (
    (id = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (SELECT app_private.has_permission('employees.manage'))
    OR (SELECT app_private.has_permission('students.view_all'))
    OR (SELECT app_private.has_permission('students.assign'))
    OR (SELECT app_private.has_permission('audit.view'))
    OR (
      kind = 'student'
      AND EXISTS (
        SELECT 1 FROM public.students AS s
        WHERE s.profile_id = profiles.id
          AND app_private.can_access_student(s.id)
      )
    )
  );

CREATE POLICY profiles_staff_insert ON public.profiles
  FOR INSERT TO app_staff
  WITH CHECK (
    (kind = 'staff' AND (SELECT app_private.has_permission('employees.manage')))
    OR (kind = 'student' AND (SELECT app_private.has_permission('students.create')))
  );

CREATE POLICY profiles_staff_update ON public.profiles
  FOR UPDATE TO app_staff
  USING (
    (id = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (SELECT app_private.has_permission('employees.manage'))
    OR (
      kind = 'student'
      AND (
        (SELECT app_private.has_permission('students.create'))
        OR (SELECT app_private.has_permission('students.update'))
      )
      AND EXISTS (
        SELECT 1 FROM public.students AS s
        WHERE s.profile_id = profiles.id
          AND app_private.can_access_student(s.id)
      )
    )
  )
  WITH CHECK (
    (id = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (SELECT app_private.has_permission('employees.manage'))
    OR (
      kind = 'student'
      AND (
        (SELECT app_private.has_permission('students.create'))
        OR (SELECT app_private.has_permission('students.update'))
      )
      AND EXISTS (
        SELECT 1 FROM public.students AS s
        WHERE s.profile_id = profiles.id
          AND app_private.can_access_student(s.id)
      )
    )
  );

-- RLS cannot compare old and new values, so this trigger protects the account
-- columns: only employees.manage may change them, and nobody may change kind.
-- Uses SECURITY INVOKER so `current_user` reflects the active role.
CREATE OR REPLACE FUNCTION app_private.enforce_profile_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user <> 'app_staff' THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Profile id, kind, and created_at cannot be changed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF (NEW.email IS DISTINCT FROM OLD.email
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.deactivated_at IS DISTINCT FROM OLD.deactivated_at
      OR NEW.session_version IS DISTINCT FROM OLD.session_version)
     AND NOT (SELECT app_private.has_permission('employees.manage')) THEN
    RAISE EXCEPTION 'Missing employees.manage permission to change account fields'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_profile_protected_columns() FROM PUBLIC;

CREATE TRIGGER profiles_protected_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_profile_protected_columns();

-- roles, permissions, role_permissions, user_roles
CREATE POLICY roles_staff_select ON public.roles
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY roles_staff_write ON public.roles
  FOR ALL TO app_staff
  USING ((SELECT app_private.has_permission('roles.manage')))
  WITH CHECK ((SELECT app_private.has_permission('roles.manage')));

CREATE POLICY permissions_staff_select ON public.permissions
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY permissions_staff_write ON public.permissions
  FOR ALL TO app_staff
  USING ((SELECT app_private.has_permission('roles.manage')))
  WITH CHECK ((SELECT app_private.has_permission('roles.manage')));

CREATE POLICY role_permissions_staff_select ON public.role_permissions
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY role_permissions_staff_write ON public.role_permissions
  FOR ALL TO app_staff
  USING ((SELECT app_private.has_permission('roles.manage')))
  WITH CHECK ((SELECT app_private.has_permission('roles.manage')));

CREATE POLICY user_roles_staff_select ON public.user_roles
  FOR SELECT TO app_staff
  USING (
    (user_id = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (SELECT app_private.has_permission('employees.manage'))
    OR (SELECT app_private.has_permission('roles.manage'))
    OR (SELECT app_private.has_permission('audit.view'))
  );
CREATE POLICY user_roles_staff_insert ON public.user_roles
  FOR INSERT TO app_staff
  WITH CHECK ((SELECT app_private.has_permission('roles.manage')));
CREATE POLICY user_roles_staff_delete ON public.user_roles
  FOR DELETE TO app_staff
  USING ((SELECT app_private.has_permission('roles.manage')));

-- students
CREATE POLICY students_staff_select ON public.students
  FOR SELECT TO app_staff
  USING (app_private.can_access_student(id));

CREATE POLICY students_staff_insert ON public.students
  FOR INSERT TO app_staff
  WITH CHECK ((SELECT app_private.has_permission('students.create')));

CREATE POLICY students_staff_update ON public.students
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(id)
    AND (
      (SELECT app_private.has_permission('students.update'))
      OR (SELECT app_private.has_permission('students.complete'))
    )
  )
  WITH CHECK (
    app_private.can_access_student(id)
    AND (
      (SELECT app_private.has_permission('students.update'))
      OR (SELECT app_private.has_permission('students.complete'))
    )
  );

-- student_assignments
CREATE POLICY student_assignments_staff_select ON public.student_assignments
  FOR SELECT TO app_staff
  USING (
    (staff_id = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR app_private.can_access_student(student_id)
  );
CREATE POLICY student_assignments_staff_insert ON public.student_assignments
  FOR INSERT TO app_staff
  WITH CHECK ((SELECT app_private.has_permission('students.assign')));
CREATE POLICY student_assignments_staff_update ON public.student_assignments
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('students.assign')))
  WITH CHECK ((SELECT app_private.has_permission('students.assign')));

-- document_types & credential_step_templates
CREATE POLICY document_types_staff_select ON public.document_types
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY document_types_staff_insert ON public.document_types
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('checklist.manage')));
CREATE POLICY document_types_staff_update ON public.document_types
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('checklist.manage')))
  WITH CHECK ((SELECT app_private.has_permission('checklist.manage')));

CREATE POLICY credential_step_templates_staff_select ON public.credential_step_templates
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY credential_step_templates_staff_insert ON public.credential_step_templates
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('recognition.manage')));
CREATE POLICY credential_step_templates_staff_update ON public.credential_step_templates
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('recognition.manage')))
  WITH CHECK ((SELECT app_private.has_permission('recognition.manage')));

-- student_documents
CREATE POLICY student_documents_staff_select ON public.student_documents
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY student_documents_staff_insert ON public.student_documents
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('checklist.manage'))
  );
CREATE POLICY student_documents_staff_update ON public.student_documents
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (
      (SELECT app_private.has_permission('checklist.manage'))
      OR (SELECT app_private.has_permission('documents.review'))
      OR (SELECT app_private.has_permission('documents.upload_for_student'))
    )
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (
      (SELECT app_private.has_permission('checklist.manage'))
      OR (SELECT app_private.has_permission('documents.review'))
      OR (SELECT app_private.has_permission('documents.upload_for_student'))
    )
  );

-- document_versions
CREATE POLICY document_versions_staff_select ON public.document_versions
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY document_versions_staff_insert ON public.document_versions
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('documents.upload_for_student'))
    AND uploaded_by = (SELECT app_private.current_app_user_id())
  );
CREATE POLICY document_versions_staff_update ON public.document_versions
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('settings.manage')))
  WITH CHECK ((SELECT app_private.has_permission('settings.manage')));

-- document_reviews (append-only)
CREATE POLICY document_reviews_staff_select ON public.document_reviews
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY document_reviews_staff_insert ON public.document_reviews
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('documents.review'))
    AND reviewer_id = (SELECT app_private.current_app_user_id())
  );

-- credential_steps
CREATE POLICY credential_steps_staff_select ON public.credential_steps
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY credential_steps_staff_insert ON public.credential_steps
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('recognition.manage'))
  );
CREATE POLICY credential_steps_staff_update ON public.credential_steps
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('recognition.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('recognition.manage'))
  );

-- university directory
CREATE POLICY academic_years_staff_select ON public.academic_years
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY academic_years_staff_insert ON public.academic_years
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('universities.manage')));
CREATE POLICY academic_years_staff_update ON public.academic_years
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('universities.manage')))
  WITH CHECK ((SELECT app_private.has_permission('universities.manage')));

CREATE POLICY universities_staff_select ON public.universities
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY universities_staff_insert ON public.universities
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('universities.manage')));
CREATE POLICY universities_staff_update ON public.universities
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('universities.manage')))
  WITH CHECK ((SELECT app_private.has_permission('universities.manage')));

CREATE POLICY courses_staff_select ON public.courses
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY courses_staff_insert ON public.courses
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('universities.manage')));
CREATE POLICY courses_staff_update ON public.courses
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('universities.manage')))
  WITH CHECK ((SELECT app_private.has_permission('universities.manage')));

CREATE POLICY course_intakes_staff_select ON public.course_intakes
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY course_intakes_staff_insert ON public.course_intakes
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('universities.manage')));
CREATE POLICY course_intakes_staff_update ON public.course_intakes
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('universities.manage')))
  WITH CHECK ((SELECT app_private.has_permission('universities.manage')));

-- applications, visibility, history, files
CREATE POLICY applications_staff_select ON public.applications
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY applications_staff_insert ON public.applications
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('applications.manage'))
  );
CREATE POLICY applications_staff_update ON public.applications
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('applications.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('applications.manage'))
  );

CREATE POLICY application_visibility_staff_select ON public.application_visibility
  FOR SELECT TO app_staff
  USING (app_private.can_read_application_as_staff(application_id));
CREATE POLICY application_visibility_staff_insert ON public.application_visibility
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_read_application_as_staff(application_id)
    AND (SELECT app_private.has_permission('applications.visibility'))
  );
CREATE POLICY application_visibility_staff_update ON public.application_visibility
  FOR UPDATE TO app_staff
  USING (
    app_private.can_read_application_as_staff(application_id)
    AND (SELECT app_private.has_permission('applications.visibility'))
  )
  WITH CHECK (
    app_private.can_read_application_as_staff(application_id)
    AND (SELECT app_private.has_permission('applications.visibility'))
  );

CREATE POLICY application_status_history_staff_select ON public.application_status_history
  FOR SELECT TO app_staff
  USING (app_private.can_read_application_as_staff(application_id));

CREATE POLICY application_files_staff_select ON public.application_files
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY application_files_staff_insert ON public.application_files
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('applications.manage'))
    AND uploaded_by = (SELECT app_private.current_app_user_id())
  );

-- scholarships
CREATE POLICY scholarship_authorities_staff_select ON public.scholarship_authorities
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY scholarship_authorities_staff_insert ON public.scholarship_authorities
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('scholarships.manage')));
CREATE POLICY scholarship_authorities_staff_update ON public.scholarship_authorities
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('scholarships.manage')))
  WITH CHECK ((SELECT app_private.has_permission('scholarships.manage')));

CREATE POLICY scholarship_programs_staff_select ON public.scholarship_programs
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY scholarship_programs_staff_insert ON public.scholarship_programs
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('scholarships.manage')));
CREATE POLICY scholarship_programs_staff_update ON public.scholarship_programs
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('scholarships.manage')))
  WITH CHECK ((SELECT app_private.has_permission('scholarships.manage')));

CREATE POLICY scholarship_cases_staff_select ON public.scholarship_cases
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY scholarship_cases_staff_insert ON public.scholarship_cases
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('scholarships.manage'))
  );
CREATE POLICY scholarship_cases_staff_update ON public.scholarship_cases
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('scholarships.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('scholarships.manage'))
  );

-- pre-enrolment, summaries, appointments, arrival checklist
CREATE POLICY pre_enrolments_staff_select ON public.pre_enrolments
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY pre_enrolments_staff_insert ON public.pre_enrolments
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('preenrolment.manage'))
  );
CREATE POLICY pre_enrolments_staff_update ON public.pre_enrolments
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('preenrolment.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('preenrolment.manage'))
  );

CREATE POLICY student_summaries_staff_select ON public.student_summaries
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY student_summaries_staff_insert ON public.student_summaries
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('summaries.manage'))
    AND uploaded_by = (SELECT app_private.current_app_user_id())
  );
CREATE POLICY student_summaries_staff_update ON public.student_summaries
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (
      (SELECT app_private.has_permission('summaries.manage'))
      OR (SELECT app_private.has_permission('summaries.release'))
    )
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (
      (SELECT app_private.has_permission('summaries.manage'))
      OR (SELECT app_private.has_permission('summaries.release'))
    )
  );

CREATE POLICY visa_appointments_staff_select ON public.visa_appointments
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY visa_appointments_staff_insert ON public.visa_appointments
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('appointments.manage'))
  );
CREATE POLICY visa_appointments_staff_update ON public.visa_appointments
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('appointments.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('appointments.manage'))
  );

CREATE POLICY arrival_checklist_items_staff_select ON public.arrival_checklist_items
  FOR SELECT TO app_staff USING (app_private.can_access_student(student_id));
CREATE POLICY arrival_checklist_items_staff_insert ON public.arrival_checklist_items
  FOR INSERT TO app_staff
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('arrival_checklist.manage'))
  );
CREATE POLICY arrival_checklist_items_staff_update ON public.arrival_checklist_items
  FOR UPDATE TO app_staff
  USING (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('arrival_checklist.manage'))
  )
  WITH CHECK (
    app_private.can_access_student(student_id)
    AND (SELECT app_private.has_permission('arrival_checklist.manage'))
  );

-- tasks, notifications, app_settings, ops_backup_log, audit_log
-- tasks.manage covers students in the caller's scope. General tasks (no student)
-- are limited to their creator unless the caller has students.view_all.
CREATE POLICY tasks_staff_select ON public.tasks
  FOR SELECT TO app_staff
  USING (
    (assigned_to = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (student_id IS NOT NULL AND app_private.can_access_student(student_id))
    OR (
      (SELECT app_private.has_permission('tasks.manage'))
      AND (
        (student_id IS NOT NULL AND app_private.can_access_student(student_id))
        OR (
          student_id IS NULL
          AND (
            created_by = (SELECT app_private.current_app_user_id())
            OR (SELECT app_private.has_permission('students.view_all'))
          )
        )
      )
    )
  );
CREATE POLICY tasks_staff_insert ON public.tasks
  FOR INSERT TO app_staff
  WITH CHECK (
    (SELECT app_private.has_permission('tasks.manage'))
    AND created_by = (SELECT app_private.current_app_user_id())
    AND (student_id IS NULL OR app_private.can_access_student(student_id))
  );
CREATE POLICY tasks_staff_update ON public.tasks
  FOR UPDATE TO app_staff
  USING (
    (assigned_to = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (
      (SELECT app_private.has_permission('tasks.manage'))
      AND (
        (student_id IS NOT NULL AND app_private.can_access_student(student_id))
        OR (
          student_id IS NULL
          AND (
            created_by = (SELECT app_private.current_app_user_id())
            OR (SELECT app_private.has_permission('students.view_all'))
          )
        )
      )
    )
  )
  WITH CHECK (
    (assigned_to = (SELECT app_private.current_app_user_id()) AND (SELECT app_private.is_active_staff()))
    OR (
      (SELECT app_private.has_permission('tasks.manage'))
      AND (
        (student_id IS NOT NULL AND app_private.can_access_student(student_id))
        OR (
          student_id IS NULL
          AND (
            created_by = (SELECT app_private.current_app_user_id())
            OR (SELECT app_private.has_permission('students.view_all'))
          )
        )
      )
    )
  );

CREATE POLICY notifications_staff_select ON public.notifications
  FOR SELECT TO app_staff
  USING (
    recipient_id = (SELECT app_private.current_app_user_id())
    AND (SELECT app_private.is_active_staff())
  );
CREATE POLICY notifications_staff_update ON public.notifications
  FOR UPDATE TO app_staff
  USING (
    recipient_id = (SELECT app_private.current_app_user_id())
    AND (SELECT app_private.is_active_staff())
  )
  WITH CHECK (
    recipient_id = (SELECT app_private.current_app_user_id())
    AND (SELECT app_private.is_active_staff())
  );

CREATE POLICY app_settings_staff_select ON public.app_settings
  FOR SELECT TO app_staff USING ((SELECT app_private.is_active_staff()));
CREATE POLICY app_settings_staff_insert ON public.app_settings
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('settings.manage')));
CREATE POLICY app_settings_staff_update ON public.app_settings
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('settings.manage')))
  WITH CHECK ((SELECT app_private.has_permission('settings.manage')));

CREATE POLICY ops_backup_log_staff_select ON public.ops_backup_log
  FOR SELECT TO app_staff
  USING (
    (SELECT app_private.has_permission('reports.view'))
    OR (SELECT app_private.has_permission('settings.manage'))
  );
CREATE POLICY ops_backup_log_staff_insert ON public.ops_backup_log
  FOR INSERT TO app_staff WITH CHECK ((SELECT app_private.has_permission('settings.manage')));
CREATE POLICY ops_backup_log_staff_update ON public.ops_backup_log
  FOR UPDATE TO app_staff
  USING ((SELECT app_private.has_permission('settings.manage')))
  WITH CHECK ((SELECT app_private.has_permission('settings.manage')));

CREATE POLICY audit_log_staff_select ON public.audit_log
  FOR SELECT TO app_staff
  USING ((SELECT app_private.has_permission('audit.view')));
