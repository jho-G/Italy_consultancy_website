-- Phase 2 pgTAP security, isolation, visibility, and business-rule test suite
-- Covers SRS v2.2 NFR-002, NFR-004, NFR-007, NFR-016, BR-003..BR-012, BR-016.

BEGIN;
SELECT plan(50);

-- Test-transaction only (rolled back at end): allow restricted roles to reach pgTAP.
DO $$
DECLARE
  v_schema text;
BEGIN
  SELECT n.nspname INTO v_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'is' AND pg_get_function_identity_arguments(p.oid) = 'anyelement, anyelement, text'
  LIMIT 1;
  IF v_schema IS NOT NULL THEN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_staff, app_student', v_schema);
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION %I.is(anyelement, anyelement, text), %I.ok(boolean, text), %I.throws_ok(text, char(5), text, text) TO app_staff, app_student',
      v_schema, v_schema, v_schema
    );
  END IF;
END
$$;

-- ============================================================================
-- 1. Schema, role, and default-privilege invariants
-- ============================================================================

SELECT is(
  (SELECT count(*)::integer FROM pg_tables WHERE schemaname IN ('public', 'app_auth') AND NOT rowsecurity),
  0,
  'all tables in public and app_auth have RLS enabled'
);

SELECT is(
  (
    SELECT count(*)::integer FROM pg_roles
    WHERE rolname IN ('app_staff', 'app_student')
      AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcanlogin
      AND NOT rolinherit AND NOT rolcreatedb AND NOT rolcreaterole
  ),
  2,
  'app_staff and app_student are restricted non-login roles without BYPASSRLS'
);

SELECT is(
  (
    SELECT count(*)::integer
    FROM information_schema.role_table_grants
    WHERE grantee = 'app_student' AND table_schema IN ('public', 'app_auth')
  ),
  0,
  'app_student has zero direct table grants on public or app_auth'
);

SELECT ok(
  NOT has_schema_privilege('anon', 'public', 'USAGE')
  AND NOT has_schema_privilege('authenticated', 'public', 'USAGE')
  AND NOT has_schema_privilege('app_staff', 'app_auth', 'USAGE')
  AND NOT has_schema_privilege('app_student', 'app_auth', 'USAGE'),
  'anon/authenticated cannot access public and app roles cannot access app_auth'
);

-- ============================================================================
-- 2. Fixtures (created as postgres, rolled back automatically at end)
-- ============================================================================

INSERT INTO public.profiles (id, email, full_name, kind, is_active, deactivated_at) VALUES
  ('10000000-0000-0000-0000-000000000001', 'student.a@test.local', 'Student A', 'student', true, NULL),
  ('10000000-0000-0000-0000-000000000002', 'student.b@test.local', 'Student B', 'student', true, NULL),
  ('10000000-0000-0000-0000-000000000003', 'student.off@test.local', 'Student Off', 'student', false, now()),
  ('10000000-0000-0000-0000-000000000011', 'counselor@test.local', 'Counselor One', 'staff', true, NULL),
  ('10000000-0000-0000-0000-000000000012', 'director@test.local', 'Director One', 'staff', true, NULL),
  ('10000000-0000-0000-0000-000000000013', 'director.off@test.local', 'Director Off', 'staff', false, now()),
  ('10000000-0000-0000-0000-000000000014', 'visa@test.local', 'Visa Officer', 'staff', true, NULL),
  ('10000000-0000-0000-0000-000000000015', 'summary.mgr@test.local', 'Summary Manager', 'staff', true, NULL);

INSERT INTO public.user_roles (user_id, role_id)
SELECT '10000000-0000-0000-0000-000000000011', id FROM public.roles WHERE key = 'counselor';
INSERT INTO public.user_roles (user_id, role_id)
SELECT '10000000-0000-0000-0000-000000000012', id FROM public.roles WHERE key = 'director';
INSERT INTO public.user_roles (user_id, role_id)
SELECT '10000000-0000-0000-0000-000000000013', id FROM public.roles WHERE key = 'director';
INSERT INTO public.user_roles (user_id, role_id)
SELECT '10000000-0000-0000-0000-000000000014', id FROM public.roles WHERE key = 'visa_officer';

-- Custom role with summaries.manage + students.view_assigned but NOT summaries.release.
INSERT INTO public.roles (id, key, name, portal)
VALUES ('90000000-0000-0000-0000-000000000001', 'summary_drafter', 'Summary Drafter', 'employee');
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT '90000000-0000-0000-0000-000000000001', id
FROM public.permissions WHERE key IN ('students.view_assigned', 'summaries.manage');
INSERT INTO public.user_roles (user_id, role_id)
VALUES ('10000000-0000-0000-0000-000000000015', '90000000-0000-0000-0000-000000000001');

INSERT INTO public.students (id, profile_id, student_number, phone, degree_level) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'ITA-2026-0001', '+251911000001', 'bachelor'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'ITA-2026-0002', '+251911000002', 'master'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 'ITA-2026-0003', '+251911000003', 'bachelor');

INSERT INTO public.student_assignments (student_id, staff_id, responsibility) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000011', 'counselor'),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000014', 'visa'),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000015', 'visa');

-- Checklist seeding assertions.
SELECT is((SELECT count(*)::integer FROM public.student_documents WHERE student_id = '20000000-0000-0000-0000-000000000001'), 10, 'registering a bachelor student seeds 10 items');
SELECT is(app_private.seed_student_documents('20000000-0000-0000-0000-000000000001'), 0, 're-seeding bachelor checklist is idempotent');
SELECT is((SELECT count(*)::integer FROM public.student_documents WHERE student_id = '20000000-0000-0000-0000-000000000002'), 10, 'registering a master student seeds 10 items');

-- Document versions for Student A & B.
INSERT INTO public.document_versions (
  id, student_document_id, student_id, version_no, storage_bucket, storage_path,
  original_filename, mime_type, size_bytes, uploaded_by
)
SELECT
  '30000000-0000-0000-0000-000000000001', sd.id, sd.student_id, 1, 'yg-italy-docs',
  '20000000-0000-0000-0000-000000000001/doc/a.pdf', 'passport-a.pdf', 'application/pdf', 1024,
  '10000000-0000-0000-0000-000000000001'
FROM public.student_documents sd WHERE sd.student_id = '20000000-0000-0000-0000-000000000001' AND sd.sort_order = 10;

INSERT INTO public.document_versions (
  id, student_document_id, student_id, version_no, storage_bucket, storage_path,
  original_filename, mime_type, size_bytes, uploaded_by
)
SELECT
  '30000000-0000-0000-0000-000000000002', sd.id, sd.student_id, 1, 'yg-italy-docs',
  '20000000-0000-0000-0000-000000000002/doc/b.pdf', 'passport-b.pdf', 'application/pdf', 1024,
  '10000000-0000-0000-0000-000000000002'
FROM public.student_documents sd WHERE sd.student_id = '20000000-0000-0000-0000-000000000002' AND sd.sort_order = 10;

-- Student A's passport is waiting for review.
UPDATE public.student_documents
SET current_version_id = '30000000-0000-0000-0000-000000000001', status = 'under_review'
WHERE student_id = '20000000-0000-0000-0000-000000000001' AND sort_order = 10;

-- University directory & applications for visibility tests.
INSERT INTO public.academic_years (id, label, is_active) VALUES
  ('40000000-0000-0000-0000-000000000001', '2026/2027', true);
INSERT INTO public.universities (id, name) VALUES
  ('41000000-0000-0000-0000-000000000001', 'University of Bologna'),
  ('41000000-0000-0000-0000-000000000002', 'Politecnico di Milano');
INSERT INTO public.courses (id, university_id, name, degree_level) VALUES
  ('42000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'Computer Science', 'bachelor'),
  ('42000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000002', 'Architecture', 'bachelor');

INSERT INTO public.applications (id, student_id, academic_year_id, university_id, course_id, status, external_ref, decision_on) VALUES
  ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001', 'accepted', 'EXT-SECRET-1', '2026-06-01'),
  ('50000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002', '42000000-0000-0000-0000-000000000002', 'preparing', 'EXT-PREP-2', NULL),
  ('50000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002', '42000000-0000-0000-0000-000000000002', 'submitted', 'EXT-HIDDEN-3', NULL);

UPDATE public.application_visibility SET visibility_mode = 'hidden'
  WHERE application_id = '50000000-0000-0000-0000-000000000003';

INSERT INTO public.application_files (
  id, application_id, student_id, file_kind, storage_bucket, storage_path,
  original_filename, mime_type, size_bytes, uploaded_by
) VALUES (
  '51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001', 'acceptance_letter', 'yg-italy-docs',
  '20000000-0000-0000-0000-000000000001/app/accept.pdf', 'acceptance.pdf', 'application/pdf', 2048,
  '10000000-0000-0000-0000-000000000014'
);

-- Notifications for Student A & B.
INSERT INTO public.notifications (id, recipient_id, event_key) VALUES
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'document_approved'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'document_approved');

-- Summaries & appointments for Student A.
INSERT INTO public.student_summaries (
  id, student_id, version_no, status, storage_bucket, storage_path,
  original_filename, size_bytes, uploaded_by, released_by, released_at
) VALUES
  ('70000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, 'draft',
   'yg-italy-docs', '20000000-0000-0000-0000-000000000001/summary/v1.pdf', 'summary-v1.pdf', 1000,
   '10000000-0000-0000-0000-000000000015', NULL, NULL),
  ('70000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 2, 'released',
   'yg-italy-docs', '20000000-0000-0000-0000-000000000001/summary/v2.pdf', 'summary-v2.pdf', 1000,
   '10000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000014', now());

-- ============================================================================
-- 3. Business-rule trigger guards (postgres context)
-- ============================================================================

SELECT throws_ok(
  $$INSERT INTO public.user_roles (user_id, role_id)
    SELECT '10000000-0000-0000-0000-000000000001', id FROM public.roles WHERE key = 'counselor'$$,
  '23514',
  NULL,
  'student cannot be assigned a staff RBAC role'
);

SELECT throws_ok(
  $$INSERT INTO public.document_reviews (document_version_id, student_document_id, student_id, reviewer_id, decision)
    SELECT dv.id, dv.student_document_id, dv.student_id, '10000000-0000-0000-0000-000000000011', 'rejected'
    FROM public.document_versions dv WHERE dv.id = '30000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'document rejection requires a standardized reason_key'
);

SELECT throws_ok(
  $$INSERT INTO public.pre_enrolments (application_id, student_id, university_id, course_id)
    VALUES ('50000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002', '42000000-0000-0000-0000-000000000002')$$,
  '23514',
  NULL,
  'pre-enrolment cannot be created for a non-accepted application'
);

SELECT throws_ok(
  $$INSERT INTO public.visa_appointments (student_id, status)
    VALUES ('20000000-0000-0000-0000-000000000001', 'obtained')$$,
  '23514',
  NULL,
  'embassy appointment cannot become obtained without a validated pre-enrolment'
);

INSERT INTO public.pre_enrolments (id, application_id, student_id, university_id, course_id, status)
VALUES ('80000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001', 'preparing');

SELECT throws_ok(
  $$UPDATE public.pre_enrolments SET university_id = '41000000-0000-0000-0000-000000000002'
    WHERE id = '80000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'pre-enrolment university_id is immutable'
);

UPDATE public.pre_enrolments SET status = 'validated' WHERE id = '80000000-0000-0000-0000-000000000001';
INSERT INTO public.visa_appointments (id, student_id, status, confirmation_bucket, confirmation_path, released)
VALUES ('81000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'obtained', 'yg-italy-docs', '20000000-0000-0000-0000-000000000001/visa/confirm.pdf', false);
SELECT ok(true, 'embassy appointment succeeds once pre-enrolment is validated');

SELECT throws_ok(
  $$UPDATE public.audit_log SET action = 'tampered'$$,
  '42501',
  NULL,
  'audit_log rejects UPDATE'
);

SELECT throws_ok(
  $$DELETE FROM public.audit_log$$,
  '42501',
  NULL,
  'audit_log rejects DELETE'
);

-- ============================================================================
-- 4. Missing & malformed user identity fails closed
-- ============================================================================

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', '', true);
SELECT is(app_private.current_app_user_id(), NULL::uuid, 'missing app.user_id returns NULL');
SELECT is((SELECT count(*)::integer FROM public.students), 0, 'app_staff with no user sees 0 students');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/doc/a.pdf'), false, 'missing user cannot read files');

SELECT set_config('app.user_id', 'not-a-uuid', true);
SELECT is(app_private.current_app_user_id(), NULL::uuid, 'malformed app.user_id returns NULL');

-- Deactivated staff sees nothing.
SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000013', true);
SELECT is(app_private.has_permission('students.view_all'), false, 'deactivated staff has no permissions');
SELECT is((SELECT count(*)::integer FROM public.students), 0, 'deactivated staff sees 0 students');

-- Counselor sees only assigned Student A, not Student B, and no audit_log/email_outbox/app_auth.
SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000011', true);
SELECT is((SELECT count(*)::integer FROM public.students), 1, 'counselor sees only assigned student');
SELECT is((SELECT student_number FROM public.students), 'ITA-2026-0001', 'counselor sees Student A');
SELECT is((SELECT count(*)::integer FROM public.audit_log), 0, 'counselor without audit.view sees 0 audit rows');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/doc/a.pdf'), true, 'assigned counselor can read Student A file');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000002/doc/b.pdf'), false, 'counselor cannot read unassigned Student B file');

SELECT throws_ok($$SELECT 1 FROM app_auth.credentials$$, '42501', NULL, 'app_staff denied on app_auth.credentials');
SELECT throws_ok($$SELECT 1 FROM public.email_outbox$$, '42501', NULL, 'app_staff denied on public.email_outbox');

-- Director (students.view_all + audit.view) sees all 3 students and audit rows.
SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000012', true);
SELECT is((SELECT count(*)::integer FROM public.students), 3, 'director sees all students');
SELECT ok((SELECT count(*) FROM public.audit_log) > 0, 'director with audit.view reads audit_log');

-- Summary drafter (summaries.manage WITHOUT summaries.release) cannot release summary.
SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000015', true);
SELECT throws_ok(
  $$UPDATE public.student_summaries SET status = 'released', released_at = now()
    WHERE id = '70000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'staff without summaries.release cannot release a summary'
);
RESET ROLE;

-- ============================================================================
-- 5. Student isolation, visibility masking, and file access gate
-- ============================================================================

SET LOCAL ROLE app_student;
SELECT set_config('app.user_id', '', true);
SELECT is((SELECT count(*)::integer FROM app_private.student_visible_profile()), 0, 'student with no user gets 0 profile rows');

SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000003', true);
SELECT is((SELECT count(*)::integer FROM app_private.student_visible_profile()), 0, 'deactivated student gets 0 profile rows');

SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000001', true);
SELECT throws_ok($$SELECT 1 FROM public.students$$, '42501', NULL, 'student denied direct SELECT on public.students');
SELECT throws_ok($$SELECT 1 FROM public.applications$$, '42501', NULL, 'student denied direct SELECT on public.applications');
SELECT throws_ok($$SELECT 1 FROM app_auth.credentials$$, '42501', NULL, 'student denied direct SELECT on app_auth.credentials');

SELECT is((SELECT student_number FROM app_private.student_visible_profile()), 'ITA-2026-0001', 'Student A reads own profile via RPC');
SELECT is(app_private.student_mark_notification_read('60000000-0000-0000-0000-000000000002'), false, 'Student A cannot mark Student B notification read');

-- Application visibility defaults: only app 1 shown (masked as under_review); app 2 counted in preparation; app 3 hidden completely.
SELECT is((SELECT count(*)::integer FROM app_private.student_visible_applications()), 1, 'only submitted/released non-hidden app is returned');
SELECT is(app_private.student_hidden_preparation_count(), 1, 'auto preparing app counted once; hidden app excluded');
SELECT is((SELECT visible_status FROM app_private.student_visible_applications()), 'under_review', 'unreleased accepted status masked as under_review');
SELECT is((SELECT external_ref FROM app_private.student_visible_applications()), NULL::text, 'external_ref masked by default');

-- File access gate for Student A.
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/doc/a.pdf'), true, 'Student A reads own document');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000002/doc/b.pdf'), false, 'Student A cannot read Student B document');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/app/accept.pdf'), false, 'Student A cannot read unreleased decision letter');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/summary/v1.pdf'), false, 'Student A cannot read draft summary');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/summary/v2.pdf'), true, 'Student A reads released summary');
SELECT is(app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/visa/confirm.pdf'), false, 'Student A cannot read unreleased appointment confirmation');
RESET ROLE;

-- Flip visibility flags and confirm Student A gains access cleanly.
UPDATE public.application_visibility SET hide_university = true, hide_course = true, release_result = true, release_letters = true
  WHERE application_id = '50000000-0000-0000-0000-000000000001';
UPDATE public.visa_appointments SET released = true
  WHERE id = '81000000-0000-0000-0000-000000000001';

SET LOCAL ROLE app_student;
SELECT set_config('app.user_id', '10000000-0000-0000-0000-000000000001', true);
SELECT ok(
  (SELECT university_name IS NULL AND course_name IS NULL AND visible_status = 'accepted' FROM app_private.student_visible_applications()),
  'hide_university/hide_course mask names while release_result reveals accepted'
);
SELECT ok(
  app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/app/accept.pdf')
  AND app_private.can_read_file('yg-italy-docs', '20000000-0000-0000-0000-000000000001/visa/confirm.pdf'),
  'released decision letter and appointment confirmation become readable'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
