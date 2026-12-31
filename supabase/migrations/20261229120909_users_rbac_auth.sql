-- Stage 2: Users, RBAC, and locked-down authentication tables (SRS v2.2 Sections 2, 3.1, 6).

-- ============================================================================
-- 1. Identity & RBAC tables (public schema — RLS enabled, zero default grants)
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  full_name text NOT NULL CHECK (length(btrim(full_name)) > 0),
  phone text,
  kind text NOT NULL CHECK (kind IN ('staff', 'student')),
  preferred_language text NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'am')),
  is_active boolean NOT NULL DEFAULT true,
  session_version integer NOT NULL DEFAULT 1 CHECK (session_version >= 1),
  deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_active_deactivated_consistency CHECK (
    (is_active AND deactivated_at IS NULL) OR (NOT is_active AND deactivated_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX profiles_email_unique_idx ON public.profiles (email);
CREATE INDEX profiles_kind_active_idx ON public.profiles (kind, is_active);

CREATE TRIGGER profiles_touch_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  description text NOT NULL DEFAULT '',
  portal text NOT NULL CHECK (portal IN ('admin', 'employee')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_.]*$'),
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE INDEX role_permissions_permission_id_idx ON public.role_permissions (permission_id);

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role_id)
);

CREATE INDEX user_roles_role_id_idx ON public.user_roles (role_id);
CREATE INDEX user_roles_assigned_by_idx ON public.user_roles (assigned_by);

-- Enforce SRS Section 2: students are never assigned staff roles.
CREATE OR REPLACE FUNCTION app_private.ensure_user_role_is_staff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind text;
BEGIN
  SELECT p.kind INTO v_kind
  FROM public.profiles AS p
  WHERE p.id = NEW.user_id;

  IF v_kind IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'Only staff accounts can hold RBAC roles (user_id=%)', NEW.user_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.ensure_user_role_is_staff() FROM PUBLIC;

CREATE TRIGGER user_roles_require_staff
  BEFORE INSERT OR UPDATE OF user_id ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_user_role_is_staff();

-- ============================================================================
-- 2. Authentication tables (app_auth schema — never accessible to app roles)
-- ============================================================================

CREATE TABLE app_auth.credentials (
  user_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  password_hash text NOT NULL CHECK (length(password_hash) > 0),
  password_updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_auth.google_accounts (
  user_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  google_sub text NOT NULL UNIQUE CHECK (length(btrim(google_sub)) > 0),
  verified_email text NOT NULL CHECK (verified_email = lower(btrim(verified_email)) AND position('@' IN verified_email) > 1),
  linked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_auth.mfa_factors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  factor_type text NOT NULL DEFAULT 'totp' CHECK (factor_type IN ('totp')),
  encrypted_secret text NOT NULL CHECK (length(encrypted_secret) > 0),
  verified_at timestamptz,
  last_used_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, factor_type)
);

CREATE TABLE app_auth.mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE CHECK (length(code_hash) > 0),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mfa_recovery_codes_active_user_idx
  ON app_auth.mfa_recovery_codes (user_id)
  WHERE used_at IS NULL;

CREATE TABLE app_auth.auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('invite', 'password_reset')),
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) > 0),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  invalidated_at timestamptz,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);

CREATE INDEX auth_tokens_active_user_purpose_idx
  ON app_auth.auth_tokens (user_id, purpose)
  WHERE used_at IS NULL AND invalidated_at IS NULL;

CREATE INDEX auth_tokens_created_by_idx ON app_auth.auth_tokens (created_by);

CREATE TABLE app_auth.login_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_type text NOT NULL CHECK (attempt_type IN ('login', 'mfa', 'password_reset')),
  identifier text,
  ip_address inet,
  succeeded boolean NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  CHECK (identifier IS NOT NULL OR ip_address IS NOT NULL)
);

CREATE INDEX login_attempts_identifier_failed_idx
  ON app_auth.login_attempts (attempt_type, identifier, attempted_at DESC)
  WHERE succeeded = false AND identifier IS NOT NULL;

CREATE INDEX login_attempts_ip_failed_idx
  ON app_auth.login_attempts (attempt_type, ip_address, attempted_at DESC)
  WHERE succeeded = false AND ip_address IS NOT NULL;

-- ============================================================================
-- 3. Enable RLS on every table (closed by default; Stage 6 adds explicit rules)
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

ALTER TABLE app_auth.credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_auth.google_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_auth.mfa_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_auth.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_auth.auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_auth.login_attempts ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. Seed the 8 staff roles, fine-grained permissions, and default mappings
-- ============================================================================

INSERT INTO public.roles (key, name, description, portal) VALUES
  ('super_admin', 'Super Admin', 'Full system access, bootstrapping, RBAC management, and system settings.', 'admin'),
  ('director', 'Director', 'Read-all oversight across students, applications, documents, reports, and audit logs.', 'admin'),
  ('ops_manager', 'Operations Manager', 'Assign/reassign staff, monitor workload, manage visibility, tasks, and reports.', 'admin'),
  ('counselor', 'Counselor', 'Manage assigned student profiles, tasks, manual completion, and arrival checklists.', 'employee'),
  ('admission_officer', 'Admission Officer', 'Manage university directory, applications, and decision letters.', 'employee'),
  ('document_officer', 'Document Officer', 'Manage checklists, review/approve/reject documents, and track credential recognition.', 'employee'),
  ('scholarship_officer', 'Scholarship Officer', 'Manage scholarship authorities, yearly programs, and student scholarship cases.', 'employee'),
  ('visa_officer', 'Visa Officer', 'Manage Universitaly pre-enrolment, final summaries, and embassy appointments.', 'employee')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.permissions (key, description) VALUES
  ('employees.manage', 'Create, update, and deactivate staff accounts.'),
  ('roles.manage', 'Manage roles and permission assignments.'),
  ('settings.manage', 'Manage platform settings.'),
  ('students.create', 'Register student accounts and seed default checklists.'),
  ('students.view_all', 'View all student records.'),
  ('students.view_assigned', 'View assigned student records.'),
  ('students.update', 'Update permitted student profile fields.'),
  ('students.assign', 'Assign and reassign staff to students.'),
  ('students.complete', 'Manually mark a student case as completed.'),
  ('checklist.manage', 'Add custom document items or mark items not required.'),
  ('documents.review', 'Preview, approve, or reject submitted documents.'),
  ('documents.upload_for_student', 'Upload documents on behalf of a student.'),
  ('recognition.manage', 'Configure and update credential-recognition steps.'),
  ('universities.manage', 'Manage academic years, universities, courses, and intakes.'),
  ('applications.manage', 'Create and manage student university applications.'),
  ('applications.visibility', 'Control student-facing visibility flags on applications.'),
  ('scholarships.manage', 'Manage scholarship authorities, programs, and cases.'),
  ('preenrolment.manage', 'Manage Universitaly pre-enrolment records.'),
  ('appointments.manage', 'Manage embassy appointment records.'),
  ('summaries.manage', 'Upload and manage versioned final summaries.'),
  ('summaries.release', 'Release final summaries to students.'),
  ('arrival_checklist.manage', 'Manage final preparation and post-arrival checklist items.'),
  ('tasks.manage', 'Create and update staff tasks.'),
  ('reports.view', 'View aggregate operational reports.'),
  ('exports.run', 'Run permission-checked CSV exports.'),
  ('audit.view', 'Read immutable audit logs.')
ON CONFLICT (key) DO NOTHING;

-- super_admin gets every permission.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles AS r
CROSS JOIN public.permissions AS p
WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;

-- Scoped role mappings aligned with SRS Section 2.1.
WITH mappings (role_key, permission_key) AS (
  VALUES
    ('director', 'students.view_all'),
    ('director', 'reports.view'),
    ('director', 'audit.view'),

    ('ops_manager', 'students.view_all'),
    ('ops_manager', 'students.create'),
    ('ops_manager', 'students.assign'),
    ('ops_manager', 'applications.visibility'),
    ('ops_manager', 'tasks.manage'),
    ('ops_manager', 'reports.view'),

    ('counselor', 'students.view_assigned'),
    ('counselor', 'students.update'),
    ('counselor', 'students.complete'),
    ('counselor', 'tasks.manage'),
    ('counselor', 'arrival_checklist.manage'),

    ('admission_officer', 'students.view_assigned'),
    ('admission_officer', 'universities.manage'),
    ('admission_officer', 'applications.manage'),

    ('document_officer', 'students.view_assigned'),
    ('document_officer', 'checklist.manage'),
    ('document_officer', 'documents.review'),
    ('document_officer', 'documents.upload_for_student'),
    ('document_officer', 'recognition.manage'),

    ('scholarship_officer', 'students.view_assigned'),
    ('scholarship_officer', 'scholarships.manage'),

    ('visa_officer', 'students.view_assigned'),
    ('visa_officer', 'preenrolment.manage'),
    ('visa_officer', 'summaries.manage'),
    ('visa_officer', 'summaries.release'),
    ('visa_officer', 'appointments.manage')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM mappings AS m
JOIN public.roles AS r ON r.key = m.role_key
JOIN public.permissions AS p ON p.key = m.permission_key
ON CONFLICT DO NOTHING;
