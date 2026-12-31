-- Stage 5: Pre-enrolment, final summaries, embassy appointments, arrival
-- checklists, tasks, notifications, email outbox, settings, backup log,
-- immutable audit log, and business-rule triggers (SRS v2.2 Sections 3.6-3.9,
-- 3.11, 5, 6).

-- ============================================================================
-- 1. Pre-enrolment (admission-locked — FR-035..037, BR-010, BR-011)
-- ============================================================================

CREATE TABLE public.pre_enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES public.applications (id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  university_id uuid NOT NULL REFERENCES public.universities (id) ON DELETE RESTRICT,
  course_id uuid NOT NULL REFERENCES public.courses (id) ON DELETE RESTRICT,
  assigned_officer uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'not_started' CHECK (
    status IN (
      'not_started',
      'preparing',
      'ready_to_submit',
      'submitted',
      'under_university_review',
      'additional_information_requested',
      'validated',
      'rejected',
      'completed'
    )
  ),
  universitaly_ref text,
  submitted_on date,
  validated_on date,
  additional_request text,
  student_note text,
  supporting_storage_bucket text,
  supporting_storage_path text UNIQUE,
  visible boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (application_id, student_id, university_id, course_id)
    REFERENCES public.applications (id, student_id, university_id, course_id) ON DELETE RESTRICT
);

CREATE INDEX pre_enrolments_student_status_idx ON public.pre_enrolments (student_id, status);
CREATE INDEX pre_enrolments_university_id_idx ON public.pre_enrolments (university_id);
CREATE INDEX pre_enrolments_course_id_idx ON public.pre_enrolments (course_id);
CREATE INDEX pre_enrolments_assigned_officer_idx ON public.pre_enrolments (assigned_officer);
CREATE INDEX pre_enrolments_created_by_idx ON public.pre_enrolments (created_by);
CREATE INDEX pre_enrolments_composite_app_idx
  ON public.pre_enrolments (application_id, student_id, university_id, course_id);

CREATE TRIGGER pre_enrolments_touch_updated_at
  BEFORE UPDATE ON public.pre_enrolments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TRIGGER pre_enrolments_require_staff_officer
  BEFORE INSERT OR UPDATE OF assigned_officer ON public.pre_enrolments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_assigned_officer_is_staff();

CREATE OR REPLACE FUNCTION app_private.enforce_preenrolment_admission_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT a.status, a.student_id, a.university_id, a.course_id
    INTO v_app
    FROM public.applications AS a
    WHERE a.id = NEW.application_id
    FOR UPDATE; -- Blocks a concurrent status change on the application.

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Application not found for pre-enrolment (application_id=%)', NEW.application_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_app.status <> 'accepted' THEN
      RAISE EXCEPTION 'Pre-enrolment requires an accepted application (status=%)', v_app.status
        USING ERRCODE = 'check_violation';
    END IF;

    -- Always copy locked identity columns from the accepted application.
    NEW.student_id := v_app.student_id;
    NEW.university_id := v_app.university_id;
    NEW.course_id := v_app.course_id;
    RETURN NEW;
  END IF;

  -- On UPDATE, locked columns are strictly immutable.
  IF NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.university_id IS DISTINCT FROM OLD.university_id
     OR NEW.course_id IS DISTINCT FROM OLD.course_id THEN
    RAISE EXCEPTION 'Pre-enrolment application_id, student_id, university_id, and course_id cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_preenrolment_admission_lock() FROM PUBLIC;

CREATE TRIGGER pre_enrolments_admission_lock
  BEFORE INSERT OR UPDATE ON public.pre_enrolments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_preenrolment_admission_lock();

-- Reverse guard: an application cannot lose its acceptance while a live
-- pre-enrolment depends on it. Undo in order: appointment, pre-enrolment, application.
CREATE OR REPLACE FUNCTION app_private.enforce_application_status_dependants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status NOT IN ('accepted', 'closed') AND EXISTS (
    SELECT 1
    FROM public.pre_enrolments AS pe
    WHERE pe.application_id = NEW.id
      AND pe.status <> 'rejected'
  ) THEN
    RAISE EXCEPTION 'Application cannot move to % while it has an active pre-enrolment', NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_application_status_dependants() FROM PUBLIC;

CREATE TRIGGER applications_status_dependants
  BEFORE UPDATE OF status ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_application_status_dependants();

-- ============================================================================
-- 2. Final summaries, embassy appointments & post-arrival checklists
-- ============================================================================

CREATE TABLE public.student_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  version_no integer NOT NULL CHECK (version_no >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'released')),
  storage_bucket text NOT NULL CHECK (length(btrim(storage_bucket)) > 0),
  storage_path text NOT NULL UNIQUE CHECK (length(btrim(storage_path)) > 0),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) > 0),
  mime_type text NOT NULL DEFAULT 'application/pdf' CHECK (mime_type IN ('application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  notes text,
  uploaded_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  released_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, version_no),
  CONSTRAINT student_summaries_release_consistency CHECK (
    (status = 'released' AND released_at IS NOT NULL)
    OR (status <> 'released' AND released_at IS NULL)
  )
);

CREATE INDEX student_summaries_uploaded_by_idx ON public.student_summaries (uploaded_by);
CREATE INDEX student_summaries_released_by_idx ON public.student_summaries (released_by);

CREATE TRIGGER student_summaries_touch_updated_at
  BEFORE UPDATE ON public.student_summaries
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.visa_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  assigned_officer uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'not_scheduled' CHECK (
    status IN (
      'not_scheduled',
      'request_in_progress',
      'obtained',
      'rescheduled',
      'attended',
      'completed',
      'cancelled'
    )
  ),
  embassy text,
  appointment_at timestamptz,
  location text,
  reference text,
  confirmation_bucket text,
  confirmation_path text UNIQUE,
  instructions text,
  released boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX visa_appointments_student_status_idx ON public.visa_appointments (student_id, status);
CREATE INDEX visa_appointments_upcoming_idx
  ON public.visa_appointments (appointment_at)
  WHERE appointment_at IS NOT NULL AND status IN ('obtained', 'rescheduled');
CREATE INDEX visa_appointments_assigned_officer_idx ON public.visa_appointments (assigned_officer);
CREATE INDEX visa_appointments_created_by_idx ON public.visa_appointments (created_by);

CREATE TRIGGER visa_appointments_touch_updated_at
  BEFORE UPDATE ON public.visa_appointments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TRIGGER visa_appointments_require_staff_officer
  BEFORE INSERT OR UPDATE OF assigned_officer ON public.visa_appointments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_assigned_officer_is_staff();

CREATE OR REPLACE FUNCTION app_private.enforce_appointment_validation_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_validated boolean;
BEGIN
  IF NEW.status IN ('obtained', 'rescheduled', 'attended', 'completed') THEN
    -- Same lock as the reverse guard, so the two checks cannot pass each other.
    PERFORM 1 FROM public.students AS s WHERE s.id = NEW.student_id FOR NO KEY UPDATE;

    SELECT EXISTS (
      SELECT 1
      FROM public.pre_enrolments AS pe
      WHERE pe.student_id = NEW.student_id
        AND pe.status IN ('validated', 'completed')
    ) INTO v_has_validated;

    IF NOT v_has_validated THEN
      RAISE EXCEPTION 'Embassy appointment cannot move to % without a validated or completed pre-enrolment',
        NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_appointment_validation_lock() FROM PUBLIC;

CREATE TRIGGER visa_appointments_validation_lock
  BEFORE INSERT OR UPDATE OF status, student_id ON public.visa_appointments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_appointment_validation_lock();

-- Reverse guard: a pre-enrolment cannot lose validation while an appointment
-- relies on it, and cannot be reopened once its application is no longer accepted.
CREATE OR REPLACE FUNCTION app_private.enforce_preenrolment_status_dependants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_app_status text;
BEGIN
  IF OLD.status = 'rejected' AND NEW.status <> 'rejected' THEN
    SELECT a.status INTO v_app_status
    FROM public.applications AS a
    WHERE a.id = NEW.application_id
    FOR UPDATE;

    IF v_app_status NOT IN ('accepted', 'closed') THEN
      RAISE EXCEPTION 'Pre-enrolment cannot be reopened for an application with status %', v_app_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status IN ('validated', 'completed') AND NEW.status NOT IN ('validated', 'completed') THEN
    PERFORM 1 FROM public.students AS s WHERE s.id = NEW.student_id FOR NO KEY UPDATE;

    IF EXISTS (
      SELECT 1
      FROM public.visa_appointments AS va
      WHERE va.student_id = NEW.student_id
        AND va.status IN ('obtained', 'rescheduled', 'attended', 'completed')
    ) AND NOT EXISTS (
      SELECT 1
      FROM public.pre_enrolments AS pe
      WHERE pe.student_id = NEW.student_id
        AND pe.id <> NEW.id
        AND pe.status IN ('validated', 'completed')
    ) THEN
      RAISE EXCEPTION 'Pre-enrolment cannot move to % while an embassy appointment depends on it', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_preenrolment_status_dependants() FROM PUBLIC;

CREATE TRIGGER pre_enrolments_status_dependants
  BEFORE UPDATE OF status ON public.pre_enrolments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_preenrolment_status_dependants();

CREATE TABLE public.arrival_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  item_key text,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  instructions text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done', 'not_needed')),
  owner_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  due_on date,
  completed_on date,
  completion_notes text,
  visible boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX arrival_checklist_items_student_sort_idx
  ON public.arrival_checklist_items (student_id, sort_order);
CREATE INDEX arrival_checklist_items_owner_id_idx
  ON public.arrival_checklist_items (owner_id);

CREATE TRIGGER arrival_checklist_items_touch_updated_at
  BEFORE UPDATE ON public.arrival_checklist_items
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

-- ============================================================================
-- 3. Operations: tasks, notifications, email outbox, settings, backup log
-- ============================================================================

CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid REFERENCES public.students (id) ON DELETE SET NULL,
  assigned_to uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  task_type text NOT NULL CHECK (
    task_type IN (
      'review_document',
      'application_deadline_soon',
      'scholarship_deadline_soon',
      'overdue_document_review',
      'appointment_reminder',
      'manual'
    )
  ),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  description text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  dedupe_key text UNIQUE,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tasks_student_id_idx ON public.tasks (student_id);
CREATE INDEX tasks_assigned_status_idx ON public.tasks (assigned_to, status);
CREATE INDEX tasks_due_open_idx ON public.tasks (due_at) WHERE status IN ('open', 'in_progress');
CREATE INDEX tasks_created_by_idx ON public.tasks (created_by);

CREATE TRIGGER tasks_touch_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  event_key text NOT NULL CHECK (length(btrim(event_key)) > 0),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_recipient_created_idx
  ON public.notifications (recipient_id, created_at DESC);
CREATE INDEX notifications_recipient_unread_idx
  ON public.notifications (recipient_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  recipient_email text NOT NULL CHECK (
    recipient_email = lower(btrim(recipient_email)) AND position('@' IN recipient_email) > 1
  ),
  template_key text NOT NULL CHECK (length(btrim(template_key)) > 0),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  provider_message_id text,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_outbox_recipient_id_idx ON public.email_outbox (recipient_id);
CREATE INDEX email_outbox_pending_idx
  ON public.email_outbox (status, scheduled_for)
  WHERE status IN ('pending', 'failed');

CREATE TABLE public.app_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]*$'),
  value jsonb NOT NULL,
  description text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX app_settings_updated_by_idx ON public.app_settings (updated_by);

CREATE TRIGGER app_settings_touch_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.ops_backup_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_type text NOT NULL CHECK (backup_type IN ('database', 'storage', 'full', 'restore_drill')),
  status text NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
  location text,
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  checksum text,
  notes text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  recorded_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL
);

CREATE INDEX ops_backup_log_recorded_by_idx ON public.ops_backup_log (recorded_by);
CREATE INDEX ops_backup_log_started_idx ON public.ops_backup_log (started_at DESC);

-- ============================================================================
-- 4. Immutable audit log & audit_row() triggers (FR-051, FR-052, BR-016)
-- ============================================================================

CREATE TABLE public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  table_name text,
  record_id text,
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_table_record_created_idx
  ON public.audit_log (table_name, record_id, created_at DESC);
CREATE INDEX audit_log_actor_created_idx
  ON public.audit_log (actor_id, created_at DESC);
CREATE INDEX audit_log_created_idx
  ON public.audit_log (created_at DESC);

CREATE OR REPLACE FUNCTION app_private.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only and cannot be modified or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

REVOKE ALL ON FUNCTION app_private.prevent_audit_log_mutation() FROM PUBLIC;

CREATE TRIGGER audit_log_immutable
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION app_private.audit_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_diff jsonb := '{}'::jsonb;
  v_key text;
  v_record_id text;
  v_sensitive text[] := ARRAY['password_hash', 'encrypted_secret', 'token_hash', 'code_hash'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW) - v_sensitive;
    v_record_id := coalesce(v_new ->> 'id', v_new ->> 'application_id', v_new ->> 'role_id');
    INSERT INTO public.audit_log (actor_id, action, table_name, record_id, changes)
    VALUES (app_private.current_app_user_id(), 'INSERT', TG_TABLE_NAME, v_record_id, v_new);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_old := to_jsonb(OLD) - v_sensitive;
    v_record_id := coalesce(v_old ->> 'id', v_old ->> 'application_id', v_old ->> 'role_id');
    INSERT INTO public.audit_log (actor_id, action, table_name, record_id, changes)
    VALUES (app_private.current_app_user_id(), 'DELETE', TG_TABLE_NAME, v_record_id, v_old);
    RETURN OLD;
  ELSE
    v_old := to_jsonb(OLD) - v_sensitive;
    v_new := to_jsonb(NEW) - v_sensitive;
    v_record_id := coalesce(v_new ->> 'id', v_new ->> 'application_id', v_new ->> 'role_id');

    FOR v_key IN SELECT jsonb_object_keys(v_new)
    LOOP
      IF v_key = 'updated_at' THEN
        CONTINUE;
      END IF;
      IF (v_old -> v_key) IS DISTINCT FROM (v_new -> v_key) THEN
        v_diff := v_diff || jsonb_build_object(
          v_key,
          jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key)
        );
      END IF;
    END LOOP;

    IF v_diff <> '{}'::jsonb THEN
      INSERT INTO public.audit_log (actor_id, action, table_name, record_id, changes)
      VALUES (app_private.current_app_user_id(), 'UPDATE', TG_TABLE_NAME, v_record_id, v_diff);
    END IF;
    RETURN NEW;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_private.audit_row() FROM PUBLIC;

-- Attach audit triggers to the 10 sensitive tables listed in SRS FR-051, plus
-- profiles (deactivation, email) and role_permissions (role changes, BR-016).
CREATE TRIGGER audit_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_role_permissions
  AFTER INSERT OR UPDATE OR DELETE ON public.role_permissions
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_students
  AFTER INSERT OR UPDATE OR DELETE ON public.students
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_student_assignments
  AFTER INSERT OR UPDATE OR DELETE ON public.student_assignments
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_user_roles
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_applications
  AFTER INSERT OR UPDATE OR DELETE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_application_visibility
  AFTER INSERT OR UPDATE OR DELETE ON public.application_visibility
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_document_reviews
  AFTER INSERT OR UPDATE OR DELETE ON public.document_reviews
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_pre_enrolments
  AFTER INSERT OR UPDATE OR DELETE ON public.pre_enrolments
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_student_summaries
  AFTER INSERT OR UPDATE OR DELETE ON public.student_summaries
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_visa_appointments
  AFTER INSERT OR UPDATE OR DELETE ON public.visa_appointments
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

CREATE TRIGGER audit_scholarship_cases
  AFTER INSERT OR UPDATE OR DELETE ON public.scholarship_cases
  FOR EACH ROW EXECUTE FUNCTION app_private.audit_row();

-- ============================================================================
-- 5. Enable RLS on all Stage 5 tables
-- ============================================================================

ALTER TABLE public.pre_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arrival_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_backup_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
