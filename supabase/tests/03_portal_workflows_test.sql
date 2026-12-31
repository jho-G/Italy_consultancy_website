-- Service roles, registration, uploads, letters, zero-leak notifications, and
-- daily jobs. Covers SRS FR-004, 008, 014, 019, 022, 031, 043-046, 051, NFR-016.

BEGIN;
SELECT plan(52);

DO $$
DECLARE v_schema text;
BEGIN
  SELECT n.nspname INTO v_schema FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'is' AND pg_get_function_identity_arguments(p.oid) = 'anyelement, anyelement, text' LIMIT 1;
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_staff, app_student, app_auth_service, app_jobs', v_schema);
END $$;

INSERT INTO public.profiles (id, email, full_name, kind) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'a@test.local', 'Student A', 'student'),
  ('a0000000-0000-4000-8000-000000000002', 'b@test.local', 'Student B', 'student'),
  ('a0000000-0000-4000-8000-000000000010', 'super@test.local', 'Super', 'staff'),
  ('a0000000-0000-4000-8000-000000000011', 'counselor@test.local', 'Counselor', 'staff'),
  ('a0000000-0000-4000-8000-000000000012', 'ops@test.local', 'Ops', 'staff'),
  ('a0000000-0000-4000-8000-000000000014', 'docs@test.local', 'Docs', 'staff');
INSERT INTO public.user_roles (user_id, role_id)
SELECT v.u::uuid, r.id FROM (VALUES
  ('a0000000-0000-4000-8000-000000000010', 'super_admin'), ('a0000000-0000-4000-8000-000000000011', 'counselor'),
  ('a0000000-0000-4000-8000-000000000012', 'ops_manager'), ('a0000000-0000-4000-8000-000000000014', 'document_officer')
) AS v (u, k) JOIN public.roles AS r ON r.key = v.k;
INSERT INTO public.students (id, profile_id, student_number, phone, degree_level) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'ITA-2026-9001', '1', 'bachelor'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'ITA-2026-9002', '1', 'bachelor');
INSERT INTO public.student_assignments (student_id, staff_id, responsibility) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', 'counselor'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000014', 'document'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000012', 'counselor');
UPDATE public.student_documents SET id = 'c1000000-0000-4000-8000-000000000001'
  WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND sort_order = 10;
UPDATE public.student_documents SET id = 'c1000000-0000-4000-8000-000000000002'
  WHERE student_id = 'b0000000-0000-4000-8000-000000000002' AND sort_order = 10;

-- 1. Service roles ------------------------------------------------------------
SELECT is((SELECT count(*)::integer FROM information_schema.role_table_grants WHERE grantee IN ('app_login', 'app_jobs')
  AND table_schema IN ('public', 'app_auth')), 0, 'app_login and app_jobs have no table grants');
SELECT ok((SELECT bool_and(NOT rolbypassrls AND NOT rolsuper AND NOT rolinherit) FROM pg_roles
  WHERE rolname IN ('app_login', 'app_auth_service', 'app_jobs')), 'service roles cannot bypass RLS or inherit rights');
SELECT is((SELECT count(*)::integer FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app_private' AND has_function_privilege('public', p.oid, 'EXECUTE')), 0, 'no app_private function is open to PUBLIC');

SET LOCAL ROLE app_auth_service;
SELECT throws_ok($$SELECT 1 FROM public.students$$, '42501', NULL, 'auth service cannot read students');
SELECT throws_ok($$UPDATE public.profiles SET email = 'x@test.local'$$, '42501', NULL, 'auth service cannot change emails');
SELECT lives_ok($$SELECT app_private.log_security_event(NULL, 'login_failed', '{}')$$, 'auth service records security events');
RESET ROLE;
SET LOCAL ROLE app_jobs;
SELECT throws_ok($$SELECT 1 FROM public.email_outbox$$, '42501', NULL, 'jobs role cannot read tables');
RESET ROLE;

-- 2. Registration and case rules ----------------------------------------------
SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000012', true);
SELECT ok(app_private.next_student_number() ~ '^ITA-[0-9]{4}-0*[0-9]+$', 'student numbers follow the format');
SELECT isnt(app_private.next_student_number(), app_private.next_student_number(), 'student numbers are unique');
SELECT throws_ok($$UPDATE public.student_assignments SET unassigned_at = now()
  WHERE student_id = 'b0000000-0000-4000-8000-000000000002'$$, '23514', NULL, 'the last employee cannot be removed');
SELECT lives_ok($$UPDATE public.student_assignments SET unassigned_at = now()
  WHERE student_id = 'b0000000-0000-4000-8000-000000000001' AND responsibility = 'counselor'$$, 'an employee can be removed while another remains');
INSERT INTO public.student_assignments (student_id, staff_id, responsibility)
  VALUES ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', 'counselor');
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000014', true);
SELECT throws_ok($$SELECT app_private.next_student_number()$$, '42501', NULL, 'document officer cannot register students');
SELECT is((SELECT count(*)::integer FROM app_private.staff_directory()), 4, 'officers can see colleague names');
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000011', true);
UPDATE public.students SET case_status = 'completed' WHERE id = 'b0000000-0000-4000-8000-000000000001';
SELECT is((SELECT completed_by FROM public.students WHERE id = 'b0000000-0000-4000-8000-000000000001'),
  'a0000000-0000-4000-8000-000000000011'::uuid, 'completion records who did it');
UPDATE public.students SET case_status = 'active' WHERE id = 'b0000000-0000-4000-8000-000000000001';
RESET ROLE;
DELETE FROM public.role_permissions WHERE permission_id = (SELECT id FROM public.permissions WHERE key = 'students.complete')
  AND role_id = (SELECT id FROM public.roles WHERE key = 'counselor');
SET LOCAL ROLE app_staff;
SELECT throws_ok($$UPDATE public.students SET case_status = 'completed' WHERE id = 'b0000000-0000-4000-8000-000000000001'$$,
  '42501', NULL, 'completing a case needs its own permission');
RESET ROLE;

-- 3. Student upload and review --------------------------------------------------
SET LOCAL ROLE app_student;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000001', true);
SELECT throws_ok($$SELECT app_private.submit_document_version('c1000000-0000-4000-8000-000000000002', 'docs',
  'b0000000-0000-4000-8000-000000000002/c1000000-0000-4000-8000-000000000002/x.pdf', 'x.pdf', 'application/pdf', 10, 1, 'h')$$,
  '42501', NULL, 'a student cannot upload to another student''s item');
SELECT throws_ok($$SELECT app_private.submit_document_version('c1000000-0000-4000-8000-000000000001', 'docs',
  'elsewhere/x.pdf', 'x.pdf', 'application/pdf', 10, 1, 'h')$$, '23514', NULL, 'storage paths outside the student folder are refused');
SELECT lives_ok($$SELECT app_private.submit_document_version('c1000000-0000-4000-8000-000000000001', 'docs',
  'b0000000-0000-4000-8000-000000000001/c1000000-0000-4000-8000-000000000001/x.pdf', 'x.pdf', 'application/pdf', 10, 1, 'h')$$,
  'a student uploads their own document');
SELECT throws_ok($$SELECT app_private.submit_document_version('c1000000-0000-4000-8000-000000000001', 'docs',
  'b0000000-0000-4000-8000-000000000001/c1000000-0000-4000-8000-000000000001/y.pdf', 'y.pdf', 'application/pdf', 10, 1, 'h')$$,
  '23514', NULL, 'a document under review cannot be replaced');
RESET ROLE;
SELECT is((SELECT array_agg(assigned_to) FROM public.tasks WHERE task_type = 'review_document'),
  ARRAY['a0000000-0000-4000-8000-000000000014'::uuid], 'the document officer gets one review task');

-- Wednesday upload: Friday is 2 working days later, Monday is 3.
UPDATE public.document_versions SET uploaded_at = '2026-06-03 09:00+03' WHERE original_filename = 'x.pdf';
SET LOCAL ROLE app_jobs;
SELECT is((app_private.run_daily_jobs('2026-06-07') ->> 'overdue_review_tasks')::integer, 0, 'weekends do not count as working days');
SELECT is((app_private.run_daily_jobs('2026-06-08') ->> 'overdue_review_tasks')::integer, 1, 'a review waiting over 2 working days is flagged');
SELECT is((app_private.run_daily_jobs('2026-06-09') ->> 'overdue_review_tasks')::integer, 0, 'the same review is not flagged twice');
RESET ROLE;

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000014', true);
INSERT INTO public.document_reviews (document_version_id, student_document_id, student_id, reviewer_id, decision, reason_key)
  SELECT current_version_id, id, student_id, 'a0000000-0000-4000-8000-000000000014', 'rejected', 'blurry'
  FROM public.student_documents WHERE id = 'c1000000-0000-4000-8000-000000000001';
UPDATE public.student_documents SET status = 'rejected' WHERE id = 'c1000000-0000-4000-8000-000000000001';
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.tasks WHERE status = 'open' AND student_id = 'b0000000-0000-4000-8000-000000000001'), 0, 'reviewing closes the review tasks');
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'document_rejected'), 1, 'the student is notified of the review');
SELECT is((SELECT count(*)::integer FROM public.email_outbox WHERE template_key = 'document_rejected'), 1, 'and one email is queued');

-- 4. Applications: nothing leaks before release ---------------------------------
INSERT INTO public.academic_years (id, label) VALUES ('d0000000-0000-4000-8000-000000000001', 'Test year');
INSERT INTO public.universities (id, name) VALUES ('d1000000-0000-4000-8000-000000000001', 'Secret University');
INSERT INTO public.courses (id, university_id, name, degree_level)
  VALUES ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Secret Course', 'bachelor');
INSERT INTO public.course_intakes (id, course_id, academic_year_id, deadline)
  VALUES ('d6000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', '2026-06-20');
INSERT INTO public.applications (id, student_id, academic_year_id, university_id, course_id, course_intake_id, status)
  VALUES ('d3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
    'd1000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'preparing');
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'application_updated'), 0, 'a hidden application sends nothing');
SELECT is((app_private.run_daily_jobs('2026-06-05') ->> 'application_tasks')::integer, 0, '15 days before the deadline: no task');
SELECT is((app_private.run_daily_jobs('2026-06-06') ->> 'application_tasks')::integer, 1, '14 days before the deadline: one task');
SELECT is((app_private.run_daily_jobs('2026-06-07') ->> 'application_tasks')::integer, 0, 'the deadline task is not repeated');
UPDATE public.applications SET status = 'submitted';
UPDATE public.applications SET status = 'under_review';
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'application_updated'), 2, 'visible changes are announced');
UPDATE public.applications SET status = 'accepted';
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'application_updated'), 2, 'an unreleased decision is not announced');

INSERT INTO public.application_files (id, application_id, student_id, file_kind, storage_bucket, storage_path, original_filename, mime_type, size_bytes, uploaded_by)
VALUES ('d7000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'acceptance_letter', 'docs', 'letter/1.pdf', 'Secret University acceptance.pdf', 'application/pdf', 10, 'a0000000-0000-4000-8000-000000000010');
UPDATE public.application_visibility SET release_letters = true, hide_university = true;
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'letter_released'), 0, 'a decision letter is not announced before the result');
SET LOCAL ROLE app_student;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000001', true);
SELECT is((SELECT files FROM app_private.student_visible_applications()), '[]'::jsonb, 'nor listed');
SELECT is((SELECT count(*)::integer FROM app_private.resolve_file('letter', 'd7000000-0000-4000-8000-000000000001')), 0, 'nor downloadable');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.audit_log WHERE action = 'access_denied'), 1, 'the refused download is audited');
UPDATE public.application_visibility SET release_result = true;
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key = 'letter_released'), 1, 'releasing the result announces the letter');
SET LOCAL ROLE app_student;
SELECT is((SELECT filename FROM app_private.resolve_file('letter', 'd7000000-0000-4000-8000-000000000001')),
  'acceptance_letter.pdf', 'the student download name hides the original file name');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE params::text ILIKE '%secret%')
  + (SELECT count(*)::integer FROM public.email_outbox WHERE params <> '{}'::jsonb), 0, 'notifications and emails carry no names');

SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000014', true);
SELECT is((SELECT count(*)::integer FROM app_private.resolve_file('letter', 'd7000000-0000-4000-8000-000000000001')), 1, 'assigned staff can open the letter');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.audit_log WHERE action = 'file_download'), 1, 'staff downloads are audited');

-- 5. Appointment reminder ---------------------------------------------------------
INSERT INTO public.pre_enrolments (application_id, status) VALUES ('d3000000-0000-4000-8000-000000000001', 'validated');
INSERT INTO public.visa_appointments (student_id, status, appointment_at)
  VALUES ('b0000000-0000-4000-8000-000000000001', 'obtained', '2026-07-10 09:00+03');
SELECT is((app_private.run_daily_jobs('2026-07-07') ->> 'appointment_reminders')::integer, 1, 'appointments are flagged 3 days ahead');
SELECT is((SELECT count(*)::integer FROM public.notifications WHERE event_key LIKE 'appointment%'), 0, 'an unreleased appointment stays hidden from the student');

-- 6. Email queue and sessions -------------------------------------------------------
SET LOCAL ROLE app_jobs;
SELECT ok((SELECT count(*) FROM app_private.claim_emails(100)) > 0, 'queued emails can be claimed');
SELECT is((SELECT count(*)::integer FROM app_private.claim_emails(100)), 0, 'a claimed email is not claimed twice');
RESET ROLE;

INSERT INTO app_auth.auth_tokens (user_id, purpose, token_hash, expires_at)
  VALUES ('a0000000-0000-4000-8000-000000000014', 'invite', 'h', now() + interval '1 hour');
SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000010', true);
UPDATE public.profiles SET is_active = false, deactivated_at = now() WHERE id = 'a0000000-0000-4000-8000-000000000014';
SELECT is((SELECT session_version FROM public.profiles WHERE id = 'a0000000-0000-4000-8000-000000000014'), 2, 'deactivation ends sessions');
RESET ROLE;
SELECT ok((SELECT invalidated_at IS NOT NULL FROM app_auth.auth_tokens WHERE token_hash = 'h'), 'deactivation cancels open links');

-- 7. Super Admin accounts are protected, even from people who manage employees and roles --
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r, public.permissions p
WHERE r.key = 'ops_manager' AND p.key IN ('employees.manage', 'roles.manage');
SET LOCAL ROLE app_staff;
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000012', true);
SELECT throws_ok($$UPDATE public.profiles SET email = 'mine@test.local' WHERE id = 'a0000000-0000-4000-8000-000000000010'$$,
  '42501', NULL, 'a manager cannot change a Super Admin email');
SELECT throws_ok($$INSERT INTO public.user_roles (user_id, role_id) SELECT 'a0000000-0000-4000-8000-000000000011', id FROM public.roles WHERE key = 'super_admin'$$,
  '42501', NULL, 'a manager cannot create a Super Admin');
SELECT throws_ok($$DELETE FROM public.user_roles WHERE user_id = 'a0000000-0000-4000-8000-000000000010'$$,
  '42501', NULL, 'a manager cannot demote a Super Admin');
SELECT ok(NOT app_private.can_manage_account('a0000000-0000-4000-8000-000000000010')
  AND app_private.can_manage_account('a0000000-0000-4000-8000-000000000011'), 'a manager can manage only other accounts');
SELECT set_config('app.user_id', 'a0000000-0000-4000-8000-000000000010', true);
SELECT lives_ok($$INSERT INTO public.user_roles (user_id, role_id) SELECT 'a0000000-0000-4000-8000-000000000011', id FROM public.roles WHERE key = 'super_admin'$$,
  'a Super Admin can add another');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
