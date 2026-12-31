-- Stage 4: Academic years, universities, courses, intakes, applications,
-- visibility rules, status history, decision files, and scholarships
-- (SRS v2.2 Sections 3.4, 3.5, 6).

-- ============================================================================
-- 1. University directory
-- ============================================================================

CREATE TABLE public.academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE CHECK (length(btrim(label)) > 0),
  starts_on date,
  ends_on date,
  is_active boolean NOT NULL DEFAULT false,
  rules_notes text,
  rules_source_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on > starts_on)
);

CREATE TRIGGER academic_years_touch_updated_at
  BEFORE UPDATE ON public.academic_years
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.universities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) > 0),
  city text,
  region text,
  country text NOT NULL DEFAULT 'Italy' CHECK (length(btrim(country)) > 0),
  website_url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER universities_touch_updated_at
  BEFORE UPDATE ON public.universities
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid NOT NULL REFERENCES public.universities (id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  degree_level text NOT NULL CHECK (degree_level IN ('bachelor', 'master')),
  language text NOT NULL DEFAULT 'en' CHECK (length(btrim(language)) > 0),
  website_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (university_id, name, degree_level),
  UNIQUE (id, university_id)
);

CREATE INDEX courses_university_degree_idx ON public.courses (university_id, degree_level);

CREATE TRIGGER courses_touch_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.course_intakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses (id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years (id) ON DELETE RESTRICT,
  label text NOT NULL DEFAULT 'Main' CHECK (length(btrim(label)) > 0),
  opens_on date,
  deadline date,
  pre_evaluation_deadline date,
  preenrolment_deadline date,
  source_url text,
  verified_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, academic_year_id, label),
  UNIQUE (id, course_id, academic_year_id)
);

CREATE INDEX course_intakes_academic_year_id_idx ON public.course_intakes (academic_year_id);
CREATE INDEX course_intakes_deadline_idx ON public.course_intakes (deadline) WHERE deadline IS NOT NULL;

CREATE TRIGGER course_intakes_touch_updated_at
  BEFORE UPDATE ON public.course_intakes
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

-- ============================================================================
-- 2. Applications, visibility, status history & decision files
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.ensure_assigned_officer_is_staff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kind text;
BEGIN
  IF NEW.assigned_officer IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.kind INTO v_kind
  FROM public.profiles AS p
  WHERE p.id = NEW.assigned_officer;

  IF v_kind IS DISTINCT FROM 'staff' THEN
    RAISE EXCEPTION 'assigned_officer must be a staff account (user_id=%)', NEW.assigned_officer
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.ensure_assigned_officer_is_staff() FROM PUBLIC;

CREATE TABLE public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years (id) ON DELETE RESTRICT,
  university_id uuid NOT NULL REFERENCES public.universities (id) ON DELETE RESTRICT,
  course_id uuid NOT NULL,
  course_intake_id uuid,
  assigned_officer uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (
    status IN (
      'planned',
      'researching',
      'preparing',
      'waiting_for_documents',
      'ready_to_submit',
      'submitted',
      'under_review',
      'additional_information_requested',
      'accepted',
      'rejected',
      'withdrawn',
      'closed'
    )
  ),
  internal_ref text,
  external_ref text,
  submitted_on date,
  eligibility_letter_on date,
  decision_on date,
  notes text,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, student_id),
  UNIQUE (id, student_id, university_id, course_id),
  FOREIGN KEY (course_id, university_id)
    REFERENCES public.courses (id, university_id) ON DELETE RESTRICT,
  FOREIGN KEY (course_intake_id, course_id, academic_year_id)
    REFERENCES public.course_intakes (id, course_id, academic_year_id) ON DELETE RESTRICT
);

CREATE INDEX applications_student_status_idx ON public.applications (student_id, status);
CREATE INDEX applications_academic_year_id_idx ON public.applications (academic_year_id);
CREATE INDEX applications_university_id_idx ON public.applications (university_id);
CREATE INDEX applications_course_uni_idx ON public.applications (course_id, university_id);
CREATE INDEX applications_intake_fk_idx ON public.applications (course_intake_id, course_id, academic_year_id);
CREATE INDEX applications_assigned_officer_idx ON public.applications (assigned_officer);
CREATE INDEX applications_created_by_idx ON public.applications (created_by);

CREATE TRIGGER applications_touch_updated_at
  BEFORE UPDATE ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TRIGGER applications_require_staff_officer
  BEFORE INSERT OR UPDATE OF assigned_officer ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_assigned_officer_is_staff();

CREATE TABLE public.application_visibility (
  application_id uuid PRIMARY KEY REFERENCES public.applications (id) ON DELETE CASCADE,
  visibility_mode text NOT NULL DEFAULT 'auto' CHECK (visibility_mode IN ('auto', 'released', 'hidden')),
  hide_university boolean NOT NULL DEFAULT false,
  hide_course boolean NOT NULL DEFAULT false,
  hide_reference boolean NOT NULL DEFAULT true,
  release_result boolean NOT NULL DEFAULT false,
  release_letters boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX application_visibility_updated_by_idx ON public.application_visibility (updated_by);

CREATE TRIGGER application_visibility_touch_updated_at
  BEFORE UPDATE ON public.application_visibility
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.application_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications (id) ON DELETE RESTRICT,
  from_status text,
  to_status text NOT NULL,
  changed_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  note text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX application_status_history_app_changed_idx
  ON public.application_status_history (application_id, changed_at DESC);
CREATE INDEX application_status_history_changed_by_idx
  ON public.application_status_history (changed_by);

-- Automatically create default visibility (BR-009) and initial status history (FR-028).
CREATE OR REPLACE FUNCTION app_private.on_application_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.application_visibility (application_id)
  VALUES (NEW.id)
  ON CONFLICT (application_id) DO NOTHING;

  INSERT INTO public.application_status_history (application_id, from_status, to_status, changed_by)
  VALUES (NEW.id, NULL, NEW.status, coalesce(app_private.current_app_user_id(), NEW.created_by));

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.on_application_insert() FROM PUBLIC;

CREATE TRIGGER applications_after_insert_defaults
  AFTER INSERT ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION app_private.on_application_insert();

CREATE OR REPLACE FUNCTION app_private.on_application_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.application_status_history (application_id, from_status, to_status, changed_by)
    VALUES (NEW.id, OLD.status, NEW.status, app_private.current_app_user_id());
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.on_application_status_change() FROM PUBLIC;

CREATE TRIGGER applications_after_status_update
  AFTER UPDATE OF status ON public.applications
  FOR EACH ROW
  EXECUTE FUNCTION app_private.on_application_status_change();

CREATE TABLE public.application_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  file_kind text NOT NULL CHECK (
    file_kind IN ('acceptance_letter', 'rejection_letter', 'eligibility_letter', 'other')
  ),
  storage_bucket text NOT NULL CHECK (length(btrim(storage_bucket)) > 0),
  storage_path text NOT NULL UNIQUE CHECK (length(btrim(storage_path)) > 0),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) > 0),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  uploaded_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (application_id, student_id)
    REFERENCES public.applications (id, student_id) ON DELETE RESTRICT
);

CREATE INDEX application_files_app_student_idx ON public.application_files (application_id, student_id);
CREATE INDEX application_files_student_id_idx ON public.application_files (student_id);
CREATE INDEX application_files_uploaded_by_idx ON public.application_files (uploaded_by);

-- ============================================================================
-- 3. Regional scholarships
-- ============================================================================

CREATE TABLE public.scholarship_authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) > 0),
  region text,
  website_url text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER scholarship_authorities_touch_updated_at
  BEFORE UPDATE ON public.scholarship_authorities
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.scholarship_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  authority_id uuid NOT NULL REFERENCES public.scholarship_authorities (id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years (id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  opens_on date,
  deadline date,
  ranking_date date,
  appeal_deadline date,
  requirements text,
  required_documents text[] NOT NULL DEFAULT '{}',
  source_url text,
  verified_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (authority_id, academic_year_id, name)
);

CREATE INDEX scholarship_programs_academic_year_id_idx ON public.scholarship_programs (academic_year_id);
CREATE INDEX scholarship_programs_deadline_idx ON public.scholarship_programs (deadline) WHERE deadline IS NOT NULL;

CREATE TRIGGER scholarship_programs_touch_updated_at
  BEFORE UPDATE ON public.scholarship_programs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.scholarship_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.scholarship_programs (id) ON DELETE RESTRICT,
  assigned_officer uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'not_started' CHECK (
    status IN (
      'not_started',
      'checking_requirements',
      'waiting_for_documents',
      'preparing',
      'ready_to_submit',
      'submitted',
      'under_review',
      'provisional_ranking',
      'eligible',
      'ineligible',
      'appeal_submitted',
      'final_result',
      'further_action_required',
      'completed'
    )
  ),
  external_ref text,
  submitted_on date,
  ranking_position text,
  appeal_notes text,
  result_notes text,
  visible boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, program_id)
);

CREATE INDEX scholarship_cases_program_id_idx ON public.scholarship_cases (program_id);
CREATE INDEX scholarship_cases_student_status_idx ON public.scholarship_cases (student_id, status);
CREATE INDEX scholarship_cases_assigned_officer_idx ON public.scholarship_cases (assigned_officer);
CREATE INDEX scholarship_cases_created_by_idx ON public.scholarship_cases (created_by);

CREATE TRIGGER scholarship_cases_touch_updated_at
  BEFORE UPDATE ON public.scholarship_cases
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TRIGGER scholarship_cases_require_staff_officer
  BEFORE INSERT OR UPDATE OF assigned_officer ON public.scholarship_cases
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_assigned_officer_is_staff();

-- ============================================================================
-- 4. Enable RLS on all Stage 4 tables
-- ============================================================================

ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.universities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_intakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_visibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarship_authorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarship_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scholarship_cases ENABLE ROW LEVEL SECURITY;
