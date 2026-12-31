-- Guards for account fields, deactivated staff, document review, task scope,
-- student registration, reverse status locks, and audit coverage.
-- Covers SRS FR-004, FR-008, FR-020, FR-022, FR-051, BR-003, BR-007, BR-008,
-- BR-010, BR-012, BR-016.

BEGIN;
SELECT plan(40);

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
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_staff, app_student', v_schema);
END
$$;

-- ============================================================================
-- Fixtures
-- ============================================================================

INSERT INTO public.profiles (id, email, full_name, kind, is_active, deactivated_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'a@test.local', 'Student A', 'student', true, NULL),
  ('a0000000-0000-4000-8000-000000000002', 'b@test.local', 'Student B', 'student', true, NULL),
  ('a0000000-0000-4000-8000-000000000010', 'super@test.local', 'Super', 'staff', true, NULL),
  ('a0000000-0000-4000-8000-000000000011', 'counselor@test.local', 'Counselor', 'staff', true, NULL),
  ('a0000000-0000-4000-8000-000000000012', 'ops@test.local', 'Ops', 'staff', true, NULL),
  ('a0000000-0000-4000-8000-000000000013', 'off@test.local', 'Deactivated Super', 'staff', false, now()),
  ('a0000000-0000-4000-8000-000000000014', 'docs@test.local', 'Document Officer', 'staff', true, NULL);

INSERT INTO public.user_roles (user_id, role_id)
SELECT v.user_id::uuid, r.id
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000010', 'super_admin'),
  ('a0000000-0000-4000-8000-000000000011', 'counselor'),
  ('a0000000-0000-4000-8000-000000000012', 'ops_manager'),
  ('a0000000-0000-4000-8000-000000000013', 'super_admin'),
  ('a0000000-0000-4000-8000-000000000014', 'document_officer')
) AS v (user_id, role_key)
JOIN public.roles AS r ON r.key = v.role_key;

INSERT INTO public.students (id, profile_id, student_number, phone, degree_level) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'ITA-2026-9001', '+251911000001', 'bachelor'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'ITA-2026-9002', '+251911000002', 'bachelor');

INSERT INTO public.student_assignments (student_id, staff_id, responsibility) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', 'counselor'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000013', 'document'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000014', 'document');

INSERT INTO public.tasks (id, student_id, assigned_to, task_type, title) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', NULL, 'manual', 'Student A task'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', NULL, 'manual', 'Student B task'),
  ('e0000000-0000-4000-8000-000000000003', NULL, NULL, 'manual', 'General task'),
  ('e0000000-0000-4000-8000-000000000004', NULL, 'a0000000-0000-4000-8000-000000000013', 'manual', 'Deactivated staff task');

-- Student B has an uploaded passport.
INSERT INTO public.document_versions (
  id, student_document_id, student_id, version_no, storage_bucket, storage_path,
  original_filename, mime_type, size_bytes, uploaded_by
)
SELECT 'c0000000-0000-4000-8000-000000000002', id, student_id, 1, 'docs', 'b/1.pdf', 'secret-b.pdf',
  'application/pdf', 1024, 'a0000000-0000-4000-8000-000000000002'
FROM public.student_documents
WHERE student_id = 'b0000000-0000-4000-8000-000000000002' AND sort_order = 10;

-- ============================================================================
-- 1. New functions are closed by default
-- ============================================================================

CREATE FUNCTION app_private.future_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
SELECT ok(
  NOT has_function_privilege('app_student', 'app_private.future_function()', 'EXECUTE')
  AND NOT has_function_privilege('app_staff', 'app_private.future_function()', 'EXECUTE'),
  'a new function is not executable by app roles until granted'
);

-- ============================================================================
-- 2. Deactivated staff have no access
-- ============================================================================

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000013', true);

SELECT is((SELECT count(*)::integer FROM public.profiles), 0, 'deactivated staff sees no profiles, including their own');
UPDATE public.profiles SET is_active = true, deactivated_at = NULL
  WHERE id = 'a0000000-0000-4000-8000-000000000013';
SELECT is(app_private.has_permission('roles.manage'), false, 'deactivated staff cannot reactivate themselves');
SELECT is((SELECT count(*)::integer FROM public.student_assignments), 0, 'deactivated staff sees no assignments');
SELECT is((SELECT count(*)::integer FROM public.user_roles), 0, 'deactivated staff sees no roles');
SELECT is((SELECT count(*)::integer FROM public.tasks), 0, 'deactivated staff sees no tasks');
UPDATE public.tasks SET title = 'changed' WHERE id = 'e0000000-0000-4000-8000-000000000004';
RESET ROLE;
SELECT is(
  (SELECT title FROM public.tasks WHERE id = 'e0000000-0000-4000-8000-000000000004'),
  'Deactivated staff task',
  'deactivated staff cannot update their tasks'
);

-- ============================================================================
-- 3. Protected account fields
-- ============================================================================

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000011', true);

SELECT throws_ok(
  $$UPDATE public.profiles SET email = 'new@test.local' WHERE id = 'a0000000-0000-4000-8000-000000000011'$$,
  '42501', NULL, 'staff cannot change their own email'
);
SELECT throws_ok(
  $$UPDATE public.profiles SET session_version = 99 WHERE id = 'a0000000-0000-4000-8000-000000000011'$$,
  '42501', NULL, 'staff cannot change their own session_version'
);
SELECT throws_ok(
  $$UPDATE public.profiles SET kind = 'student' WHERE id = 'a0000000-0000-4000-8000-000000000011'$$,
  '42501', NULL, 'staff cannot change their own kind'
);
UPDATE public.profiles SET preferred_language = 'am' WHERE id = 'a0000000-0000-4000-8000-000000000011';
SELECT is(
  (SELECT preferred_language FROM public.profiles WHERE id = 'a0000000-0000-4000-8000-000000000011'),
  'am', 'staff can still change their own language'
);

SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000010', true);
UPDATE public.profiles SET email = 'fixed@test.local', session_version = 2
  WHERE id = 'a0000000-0000-4000-8000-000000000011';
SELECT is(
  (SELECT email FROM public.profiles WHERE id = 'a0000000-0000-4000-8000-000000000011'),
  'fixed@test.local', 'employees.manage can change account fields'
);
SELECT throws_ok(
  $$UPDATE public.profiles SET kind = 'student' WHERE id = 'a0000000-0000-4000-8000-000000000014'$$,
  '42501', NULL, 'even employees.manage cannot change kind'
);

-- ============================================================================
-- 4. Task scope
-- ============================================================================

SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000011', true);
SELECT is(
  (SELECT array_agg(title ORDER BY title) FROM public.tasks),
  ARRAY['Student A task'], 'counselor sees only tasks of assigned students'
);
UPDATE public.tasks SET title = 'changed' WHERE id = 'e0000000-0000-4000-8000-000000000002';
SELECT throws_ok(
  $$INSERT INTO public.tasks (student_id, task_type, title, created_by)
    VALUES ('b0000000-0000-4000-8000-000000000002', 'manual', 'x', 'a0000000-0000-4000-8000-000000000011')$$,
  '42501', NULL, 'counselor cannot create a task for an unassigned student'
);
INSERT INTO public.tasks (student_id, task_type, title, created_by)
VALUES ('b0000000-0000-4000-8000-000000000001', 'manual', 'New A task', 'a0000000-0000-4000-8000-000000000011');
SELECT is((SELECT count(*)::integer FROM public.tasks), 2, 'counselor can create a task for an assigned student');

SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000012', true);
SELECT is(
  (SELECT title FROM public.tasks WHERE id = 'e0000000-0000-4000-8000-000000000002'),
  'Student B task', 'counselor could not update a task of an unassigned student'
);
SELECT is((SELECT count(*)::integer FROM public.tasks), 5, 'operations manager sees all tasks');

-- ============================================================================
-- 5. Student registration by an operations manager
-- ============================================================================

INSERT INTO public.profiles (id, email, full_name, kind)
VALUES ('a0000000-0000-4000-8000-000000000003', 'c@test.local', 'Studnet C', 'student');
INSERT INTO public.students (id, profile_id, student_number, phone, degree_level)
VALUES ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'ITA-2026-9003', '+251911000003', 'master');
SELECT is(
  (SELECT count(*)::integer FROM public.student_documents WHERE student_id = 'b0000000-0000-4000-8000-000000000003'),
  10, 'operations manager registers a student with a seeded checklist'
);
UPDATE public.profiles SET full_name = 'Student C' WHERE id = 'a0000000-0000-4000-8000-000000000003';
SELECT is(
  (SELECT full_name FROM public.profiles WHERE id = 'a0000000-0000-4000-8000-000000000003'),
  'Student C', 'operations manager can correct a student name'
);
SELECT throws_ok(
  $$UPDATE public.profiles SET is_active = false, deactivated_at = now()
    WHERE id = 'a0000000-0000-4000-8000-000000000003'$$,
  '42501', NULL, 'operations manager cannot deactivate accounts'
);

SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000011', true);
UPDATE public.profiles SET full_name = 'changed' WHERE id = 'a0000000-0000-4000-8000-000000000002';
RESET ROLE;
SELECT is(
  (SELECT full_name FROM public.profiles WHERE id = 'a0000000-0000-4000-8000-000000000002'),
  'Student B', 'counselor cannot edit an unassigned student profile'
);

-- ============================================================================
-- 6. Document upload and review
-- ============================================================================

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000014', true);

SELECT throws_ok(
  $$UPDATE public.student_documents SET status = 'approved'
    WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10$$,
  '23514', NULL, 'a document without a file or review cannot be approved'
);
SELECT throws_ok(
  $$UPDATE public.student_documents SET status = 'under_review'
    WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10$$,
  '23514', NULL, 'a document without a file cannot go to review'
);
SELECT throws_ok(
  $$UPDATE public.student_documents SET current_version_id = 'c0000000-0000-4000-8000-000000000002'
    WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10$$,
  '23503', NULL, 'current_version_id cannot point to another student''s file'
);

PREPARE upload (uuid, integer, text, integer) AS
  INSERT INTO public.document_versions (
    id, student_document_id, student_id, version_no, storage_bucket, storage_path,
    original_filename, mime_type, size_bytes, uploaded_by
  )
  SELECT $1, id, student_id, $2, 'docs', 'a/' || $2, 'passport', $3, $4, 'a0000000-0000-4000-8000-000000000014'
  FROM public.student_documents
  WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;

SELECT throws_ok(
  $$EXECUTE upload('c0000000-0000-4000-8000-000000000011', 1, 'image/png', 100)$$,
  '23514', NULL, 'an image is refused for a PDF item'
);
EXECUTE upload('c0000000-0000-4000-8000-000000000011', 1, 'application/pdf', 100);
UPDATE public.student_documents
SET current_version_id = 'c0000000-0000-4000-8000-000000000011', status = 'under_review'
WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;

SELECT throws_ok(
  $$EXECUTE upload('c0000000-0000-4000-8000-000000000012', 2, 'application/pdf', 100)$$,
  '23514', NULL, 'an item under review refuses a new file'
);

PREPARE review (uuid, text, text) AS
  INSERT INTO public.document_reviews (document_version_id, student_document_id, student_id, reviewer_id, decision, reason_key)
  SELECT id, student_document_id, student_id, 'a0000000-0000-4000-8000-000000000014', $2, $3
  FROM public.document_versions WHERE id = $1;

EXECUTE review('c0000000-0000-4000-8000-000000000011', 'rejected', 'blurry');
SELECT throws_ok(
  $$UPDATE public.student_documents SET status = 'approved'
    WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10$$,
  '23514', NULL, 'a rejected review cannot back an approval'
);
UPDATE public.student_documents SET status = 'rejected'
WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;

EXECUTE upload('c0000000-0000-4000-8000-000000000012', 2, 'application/pdf', 100);
UPDATE public.student_documents
SET current_version_id = 'c0000000-0000-4000-8000-000000000012', status = 'under_review'
WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;
SELECT throws_ok(
  $$EXECUTE review('c0000000-0000-4000-8000-000000000011', 'approved', NULL)$$,
  '23514', NULL, 'an old version cannot be reviewed'
);
EXECUTE review('c0000000-0000-4000-8000-000000000012', 'approved', NULL);
UPDATE public.student_documents SET status = 'approved'
WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;
SELECT is(
  (SELECT status FROM public.student_documents WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10),
  'approved', 'reject, replace, and approve works end to end'
);
SELECT throws_ok(
  $$EXECUTE upload('c0000000-0000-4000-8000-000000000013', 3, 'application/pdf', 100)$$,
  '23514', NULL, 'an approved item refuses a new file'
);
RESET ROLE;

-- ============================================================================
-- 7. Reverse status locks
-- ============================================================================

INSERT INTO public.academic_years (id, label) VALUES ('d0000000-0000-4000-8000-000000000001', 'Test year');
INSERT INTO public.universities (id, name) VALUES ('d1000000-0000-4000-8000-000000000001', 'Test University');
INSERT INTO public.courses (id, university_id, name, degree_level)
VALUES ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Test Course', 'bachelor');
INSERT INTO public.applications (id, student_id, academic_year_id, university_id, course_id, status)
VALUES ('d3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
  'd1000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'accepted');
INSERT INTO public.pre_enrolments (id, application_id, status)
VALUES ('d4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000001', 'validated');
INSERT INTO public.visa_appointments (id, student_id, status)
VALUES ('d5000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'obtained');

SELECT throws_ok(
  $$UPDATE public.applications SET status = 'rejected' WHERE id = 'd3000000-0000-4000-8000-000000000001'$$,
  '23514', NULL, 'an application with an active pre-enrolment cannot be rejected'
);
SELECT throws_ok(
  $$UPDATE public.pre_enrolments SET status = 'rejected' WHERE id = 'd4000000-0000-4000-8000-000000000001'$$,
  '23514', NULL, 'a pre-enrolment with an obtained appointment cannot be rejected'
);
SELECT lives_ok(
  $$UPDATE public.pre_enrolments SET status = 'completed' WHERE id = 'd4000000-0000-4000-8000-000000000001'$$,
  'validated to completed is allowed'
);
SELECT lives_ok(
  $$UPDATE public.applications SET status = 'closed' WHERE id = 'd3000000-0000-4000-8000-000000000001'$$,
  'an accepted application can be closed'
);
SELECT lives_ok(
  $$UPDATE public.visa_appointments SET status = 'cancelled' WHERE id = 'd5000000-0000-4000-8000-000000000001';
    UPDATE public.pre_enrolments SET status = 'rejected' WHERE id = 'd4000000-0000-4000-8000-000000000001';
    UPDATE public.applications SET status = 'rejected' WHERE id = 'd3000000-0000-4000-8000-000000000001'$$,
  'the case can be undone in order'
);
SELECT throws_ok(
  $$UPDATE public.pre_enrolments SET status = 'preparing' WHERE id = 'd4000000-0000-4000-8000-000000000001'$$,
  '23514', NULL, 'a pre-enrolment cannot be reopened for a rejected application'
);

-- ============================================================================
-- 8. Audit coverage
-- ============================================================================

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000010', true);
UPDATE public.profiles SET is_active = false, deactivated_at = now()
  WHERE id = 'a0000000-0000-4000-8000-000000000014';
DELETE FROM public.role_permissions
  WHERE role_id = (SELECT id FROM public.roles WHERE key = 'director')
    AND permission_id = (SELECT id FROM public.permissions WHERE key = 'reports.view');
INSERT INTO public.role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM public.roles r, public.permissions p WHERE r.key = 'director' AND p.key = 'exports.run';

SELECT is(
  (SELECT changes -> 'is_active' ->> 'to' FROM public.audit_log
   WHERE table_name = 'profiles' AND action = 'UPDATE'
     AND record_id = 'a0000000-0000-4000-8000-000000000014'
     AND actor_id = 'a0000000-0000-4000-8000-000000000010'),
  'false', 'deactivating an account is audited with its actor'
);
SELECT is(
  (SELECT count(*)::integer FROM public.audit_log
   WHERE table_name = 'role_permissions' AND action = 'DELETE'
     AND record_id = (SELECT id::text FROM public.roles WHERE key = 'director')),
  1, 'removing a permission from a role is audited'
);
SELECT is(
  (SELECT count(*)::integer FROM public.audit_log
   WHERE table_name = 'role_permissions' AND action = 'INSERT'
     AND record_id = (SELECT id::text FROM public.roles WHERE key = 'director')
     AND actor_id = 'a0000000-0000-4000-8000-000000000010'),
  1, 'adding a permission to a role is audited'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
