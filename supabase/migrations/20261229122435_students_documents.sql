-- Stage 3: Students, assignment history, document checklists, versioning,
-- reviews, and credential-recognition steps (SRS v2.2 Sections 3.2, 3.3, 6).

-- ============================================================================
-- 1. Students & staff assignments
-- ============================================================================

CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE RESTRICT,
  student_number text NOT NULL UNIQUE CHECK (student_number ~ '^ITA-[0-9]{4}-[0-9]{4,}$'),
  phone text NOT NULL CHECK (length(btrim(phone)) > 0),
  degree_level text NOT NULL CHECK (degree_level IN ('bachelor', 'master')),
  field_of_study text,
  intake text,
  case_status text NOT NULL DEFAULT 'active' CHECK (case_status IN ('active', 'completed', 'deactivated')),
  completed_at timestamptz,
  completed_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT students_completed_consistency CHECK (
    (case_status = 'completed' AND completed_at IS NOT NULL)
    OR (case_status <> 'completed' AND completed_at IS NULL)
  )
);

CREATE INDEX students_status_degree_idx ON public.students (case_status, degree_level);
CREATE INDEX students_completed_by_idx ON public.students (completed_by);
CREATE INDEX students_created_by_idx ON public.students (created_by);

CREATE TRIGGER students_touch_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE OR REPLACE FUNCTION app_private.ensure_profile_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expected_kind text := TG_ARGV[0];
  v_target_user_id uuid;
  v_actual_kind text;
BEGIN
  IF TG_TABLE_NAME = 'students' THEN
    v_target_user_id := NEW.profile_id;
  ELSIF TG_TABLE_NAME = 'student_assignments' THEN
    v_target_user_id := NEW.staff_id;
  ELSE
    RAISE EXCEPTION 'ensure_profile_kind called on unexpected table %', TG_TABLE_NAME;
  END IF;

  SELECT p.kind INTO v_actual_kind
  FROM public.profiles AS p
  WHERE p.id = v_target_user_id;

  IF v_actual_kind IS DISTINCT FROM v_expected_kind THEN
    RAISE EXCEPTION 'Expected profile kind %, got % (user_id=%)',
      v_expected_kind, coalesce(v_actual_kind, 'NULL'), v_target_user_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.ensure_profile_kind() FROM PUBLIC;

CREATE TRIGGER students_require_student_profile
  BEFORE INSERT OR UPDATE OF profile_id ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_profile_kind('student');

CREATE TABLE public.student_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  responsibility text NOT NULL CHECK (
    responsibility IN ('counselor', 'document', 'admission', 'scholarship', 'visa')
  ),
  assigned_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz,
  unassigned_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  CHECK (unassigned_at IS NULL OR unassigned_at >= assigned_at)
);

CREATE UNIQUE INDEX student_assignments_active_unique_idx
  ON public.student_assignments (student_id, staff_id, responsibility)
  WHERE unassigned_at IS NULL;

CREATE INDEX student_assignments_active_staff_student_idx
  ON public.student_assignments (staff_id, student_id)
  WHERE unassigned_at IS NULL;

CREATE INDEX student_assignments_student_id_idx ON public.student_assignments (student_id);
CREATE INDEX student_assignments_staff_id_idx ON public.student_assignments (staff_id);
CREATE INDEX student_assignments_assigned_by_idx ON public.student_assignments (assigned_by);
CREATE INDEX student_assignments_unassigned_by_idx ON public.student_assignments (unassigned_by);

CREATE TRIGGER student_assignments_require_staff_profile
  BEFORE INSERT OR UPDATE OF staff_id ON public.student_assignments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_profile_kind('staff');

-- ============================================================================
-- 2. Documents, versions, reviews & credential recognition
-- ============================================================================

CREATE TABLE public.document_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  degree_level text NOT NULL CHECK (degree_level IN ('bachelor', 'master')),
  label text NOT NULL CHECK (length(btrim(label)) > 0),
  is_required_default boolean NOT NULL DEFAULT true,
  allowed_format text NOT NULL CHECK (allowed_format IN ('pdf', 'image')),
  max_size_bytes integer NOT NULL,
  needs_recognition_default boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (degree_level, key),
  CONSTRAINT document_types_size_limit CHECK (
    (allowed_format = 'pdf' AND max_size_bytes > 0 AND max_size_bytes <= 3145728)
    OR (allowed_format = 'image' AND max_size_bytes > 0 AND max_size_bytes <= 2097152)
  )
);

CREATE TABLE public.student_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  document_type_id uuid REFERENCES public.document_types (id) ON DELETE RESTRICT,
  custom_label text,
  is_required boolean NOT NULL DEFAULT true,
  allowed_format text NOT NULL CHECK (allowed_format IN ('pdf', 'image')),
  max_size_bytes integer NOT NULL,
  status text NOT NULL DEFAULT 'missing' CHECK (
    status IN ('missing', 'processing', 'under_review', 'approved', 'rejected', 'not_required')
  ),
  needs_recognition boolean NOT NULL DEFAULT false,
  current_version_id uuid,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, student_id),
  CONSTRAINT student_documents_label_required CHECK (
    document_type_id IS NOT NULL OR length(btrim(coalesce(custom_label, ''))) > 0
  ),
  CONSTRAINT student_documents_size_limit CHECK (
    (allowed_format = 'pdf' AND max_size_bytes > 0 AND max_size_bytes <= 3145728)
    OR (allowed_format = 'image' AND max_size_bytes > 0 AND max_size_bytes <= 2097152)
  )
);

CREATE UNIQUE INDEX student_documents_student_type_unique_idx
  ON public.student_documents (student_id, document_type_id)
  WHERE document_type_id IS NOT NULL;

CREATE INDEX student_documents_student_status_idx ON public.student_documents (student_id, status);
CREATE INDEX student_documents_type_id_idx ON public.student_documents (document_type_id);
CREATE INDEX student_documents_current_version_id_idx ON public.student_documents (current_version_id);

CREATE TRIGGER student_documents_touch_updated_at
  BEFORE UPDATE ON public.student_documents
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_document_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  version_no integer NOT NULL CHECK (version_no >= 1),
  storage_bucket text NOT NULL CHECK (length(btrim(storage_bucket)) > 0),
  storage_path text NOT NULL UNIQUE CHECK (length(btrim(storage_path)) > 0),
  original_filename text NOT NULL CHECK (length(btrim(original_filename)) > 0),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  page_count integer CHECK (page_count IS NULL OR page_count >= 1),
  sha256 text,
  uploaded_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  uploaded_on_behalf boolean NOT NULL DEFAULT false,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  purged_at timestamptz,
  UNIQUE (student_document_id, version_no),
  UNIQUE (id, student_document_id, student_id),
  FOREIGN KEY (student_document_id, student_id)
    REFERENCES public.student_documents (id, student_id) ON DELETE RESTRICT,
  CONSTRAINT document_versions_size_by_mime CHECK (
    (mime_type = 'application/pdf' AND size_bytes <= 3145728)
    OR (mime_type IN ('image/jpeg', 'image/png') AND size_bytes <= 2097152)
  )
);

CREATE INDEX document_versions_student_id_idx ON public.document_versions (student_id);
CREATE INDEX document_versions_uploaded_by_idx ON public.document_versions (uploaded_by);
CREATE INDEX document_versions_doc_id_student_idx ON public.document_versions (student_document_id, student_id);

ALTER TABLE public.student_documents
  ADD CONSTRAINT student_documents_current_version_fkey
  FOREIGN KEY (current_version_id, id, student_id)
  REFERENCES public.document_versions (id, student_document_id, student_id) ON DELETE RESTRICT;

-- New versions must match the checklist item and may only be added while the
-- item is open for upload (FR-016, FR-022, BR-008).
CREATE OR REPLACE FUNCTION app_private.enforce_document_version_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc RECORD;
BEGIN
  SELECT sd.status, sd.allowed_format, sd.max_size_bytes INTO v_doc
  FROM public.student_documents AS sd
  WHERE sd.id = NEW.student_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NEW; -- The foreign key reports the missing item.
  END IF;

  IF v_doc.status NOT IN ('missing', 'processing', 'rejected') THEN
    RAISE EXCEPTION 'Cannot upload to a document item with status %', v_doc.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF (v_doc.allowed_format = 'pdf') <> (NEW.mime_type = 'application/pdf') THEN
    RAISE EXCEPTION 'File type % is not allowed for this item (expected %)', NEW.mime_type, v_doc.allowed_format
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.size_bytes > v_doc.max_size_bytes THEN
    RAISE EXCEPTION 'File exceeds the size limit of this item'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_document_version_rules() FROM PUBLIC;

CREATE TRIGGER document_versions_enforce_rules
  BEFORE INSERT ON public.document_versions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_document_version_rules();

CREATE TABLE public.document_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_version_id uuid NOT NULL,
  student_document_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  reviewer_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason_key text CHECK (
    reason_key IN ('blurry', 'page_missing', 'cut_off', 'wrong_document', 'expired', 'not_readable', 'other')
  ),
  note text,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (document_version_id, student_document_id, student_id)
    REFERENCES public.document_versions (id, student_document_id, student_id) ON DELETE RESTRICT,
  CONSTRAINT document_reviews_reason_required_on_reject CHECK (
    (decision = 'rejected' AND reason_key IS NOT NULL)
    OR (decision = 'approved' AND reason_key IS NULL)
  )
);

CREATE INDEX document_reviews_version_reviewed_idx
  ON public.document_reviews (document_version_id, reviewed_at DESC);
CREATE INDEX document_reviews_doc_id_idx ON public.document_reviews (student_document_id);
CREATE INDEX document_reviews_student_id_idx ON public.document_reviews (student_id);
CREATE INDEX document_reviews_reviewer_id_idx ON public.document_reviews (reviewer_id);
CREATE INDEX document_reviews_composite_fk_idx
  ON public.document_reviews (document_version_id, student_document_id, student_id);

-- Only the current under_review version can be reviewed (FR-020).
CREATE OR REPLACE FUNCTION app_private.enforce_review_target()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1
  FROM public.student_documents AS sd
  WHERE sd.id = NEW.student_document_id
    AND sd.current_version_id = NEW.document_version_id
    AND sd.status = 'under_review'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the current under_review version can be reviewed'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Server time, so "latest review" cannot be tied or backdated.
  NEW.reviewed_at := clock_timestamp();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_review_target() FROM PUBLIC;

CREATE TRIGGER document_reviews_enforce_target
  BEFORE INSERT ON public.document_reviews
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_review_target();

-- approved/rejected must be backed by a matching review of the current version (BR-007).
CREATE OR REPLACE FUNCTION app_private.enforce_document_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_decision text;
BEGIN
  IF NEW.status = 'under_review' AND NEW.current_version_id IS NULL THEN
    RAISE EXCEPTION 'A document needs an uploaded version before review'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IN ('approved', 'rejected') THEN
    SELECT dr.decision INTO v_decision
    FROM public.document_reviews AS dr
    WHERE dr.document_version_id = NEW.current_version_id
    ORDER BY dr.reviewed_at DESC
    LIMIT 1;

    IF v_decision IS DISTINCT FROM NEW.status THEN
      RAISE EXCEPTION 'Status % requires a matching review of the current version', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.enforce_document_status() FROM PUBLIC;

CREATE TRIGGER student_documents_enforce_status
  BEFORE INSERT OR UPDATE OF status, current_version_id ON public.student_documents
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_document_status();

CREATE TABLE public.credential_step_templates (
  step_key text PRIMARY KEY CHECK (
    step_key IN (
      'issuer_verification',
      'translation',
      'legalization',
      'comparability_statement',
      'university_acceptance'
    )
  ),
  label text NOT NULL CHECK (length(btrim(label)) > 0),
  sort_order integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.credential_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_document_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students (id) ON DELETE RESTRICT,
  step_key text NOT NULL REFERENCES public.credential_step_templates (step_key) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'in_progress', 'done', 'blocked', 'not_needed')
  ),
  reference text,
  completed_on date,
  note text,
  sort_order integer NOT NULL,
  updated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_document_id, step_key),
  FOREIGN KEY (student_document_id, student_id)
    REFERENCES public.student_documents (id, student_id) ON DELETE RESTRICT
);

CREATE INDEX credential_steps_student_id_idx ON public.credential_steps (student_id);
CREATE INDEX credential_steps_step_key_idx ON public.credential_steps (step_key);
CREATE INDEX credential_steps_updated_by_idx ON public.credential_steps (updated_by);
CREATE INDEX credential_steps_doc_id_student_idx ON public.credential_steps (student_document_id, student_id);

CREATE TRIGGER credential_steps_touch_updated_at
  BEFORE UPDATE ON public.credential_steps
  FOR EACH ROW
  EXECUTE FUNCTION app_private.touch_updated_at();

-- Helper to seed the degree-specific default checklist for a student (FR-008, FR-015).
CREATE OR REPLACE FUNCTION app_private.seed_student_documents(p_student_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_degree_level text;
  v_inserted integer := 0;
BEGIN
  SELECT s.degree_level INTO v_degree_level
  FROM public.students AS s
  WHERE s.id = p_student_id;

  IF v_degree_level IS NULL THEN
    RAISE EXCEPTION 'Student not found: %', p_student_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.student_documents (
    student_id,
    document_type_id,
    is_required,
    allowed_format,
    max_size_bytes,
    needs_recognition,
    sort_order
  )
  SELECT
    p_student_id,
    dt.id,
    dt.is_required_default,
    dt.allowed_format,
    dt.max_size_bytes,
    dt.needs_recognition_default,
    dt.sort_order
  FROM public.document_types AS dt
  WHERE dt.degree_level = v_degree_level
  ON CONFLICT (student_id, document_type_id) WHERE document_type_id IS NOT NULL DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION app_private.seed_student_documents(uuid) FROM PUBLIC;

-- Registering a student always seeds the checklist, whoever registers them.
CREATE OR REPLACE FUNCTION app_private.on_student_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM app_private.seed_student_documents(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.on_student_insert() FROM PUBLIC;

CREATE TRIGGER students_after_insert_seed_documents
  AFTER INSERT ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION app_private.on_student_insert();

-- ============================================================================
-- 3. Enable RLS on all Stage 3 tables
-- ============================================================================

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_step_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_steps ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. Seed Bachelor's & Master's checklists and recognition step templates
-- ============================================================================

INSERT INTO public.document_types (
  degree_level, key, label, is_required_default, allowed_format, max_size_bytes, needs_recognition_default, sort_order
) VALUES
  -- Bachelor's checklist (5 required, 5 optional)
  ('bachelor', 'passport_or_national_id', 'Passport or National ID', true, 'pdf', 3145728, false, 10),
  ('bachelor', 'high_school_transcript', 'High school transcript', true, 'pdf', 3145728, true, 20),
  ('bachelor', 'university_entrance_score', 'University entrance score', true, 'pdf', 3145728, false, 30),
  ('bachelor', 'english_proficiency', 'English Proficiency (IELTS, TOEFL IBT/PBT, Duolingo, or Medium of Instruction letter)', true, 'pdf', 3145728, false, 40),
  ('bachelor', 'photo', 'Photo', true, 'image', 2097152, false, 50),
  ('bachelor', 'extracurricular_certificates', 'Certificates of extracurricular activities', false, 'pdf', 3145728, false, 60),
  ('bachelor', 'recommendation_letters', 'At least two recommendation letters', false, 'pdf', 3145728, false, 70),
  ('bachelor', 'cv', 'Updated CV', false, 'pdf', 3145728, false, 80),
  ('bachelor', 'motivation_letter', 'Motivation Letter', false, 'pdf', 3145728, false, 90),
  ('bachelor', 'study_plan', 'Study Plan or essay', false, 'pdf', 3145728, false, 100),

  -- Master's checklist (8 required, 2 optional)
  ('master', 'passport_or_national_id', 'Passport or National ID', true, 'pdf', 3145728, false, 10),
  ('master', 'bachelor_transcript', 'Bachelor''s transcript', true, 'pdf', 3145728, true, 20),
  ('master', 'temporary_bachelor_degree', 'Temporary bachelor''s degree', true, 'pdf', 3145728, true, 30),
  ('master', 'english_proficiency', 'English Proficiency (Medium of Instruction letter, IELTS, TOEFL IBT/PBT, or Duolingo)', true, 'pdf', 3145728, false, 40),
  ('master', 'recommendation_letters', 'At least two recommendation letters', true, 'pdf', 3145728, false, 50),
  ('master', 'cv', 'Updated CV', true, 'pdf', 3145728, false, 60),
  ('master', 'motivation_letter', 'Motivation Letter', true, 'pdf', 3145728, false, 70),
  ('master', 'photo', 'Photo', true, 'image', 2097152, false, 80),
  ('master', 'extracurricular_certificates', 'Certificates of extracurricular activities', false, 'pdf', 3145728, false, 90),
  ('master', 'study_plan', 'Study Plan or essay', false, 'pdf', 3145728, false, 100)
ON CONFLICT (degree_level, key) DO NOTHING;

INSERT INTO public.credential_step_templates (step_key, label, sort_order) VALUES
  ('issuer_verification', 'Issuer verification', 10),
  ('translation', 'Translation', 20),
  ('legalization', 'Legalization', 30),
  ('comparability_statement', 'Comparability statement', 40),
  ('university_acceptance', 'University acceptance', 50)
ON CONFLICT (step_key) DO NOTHING;
