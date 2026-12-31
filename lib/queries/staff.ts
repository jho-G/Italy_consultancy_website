import type { ClientBase } from "pg";
import { PAGE_SIZE } from "@/lib/portal";
import { all, one } from "./shared";

// Everything here runs as app_staff, so RLS already limits rows to the
// caller's students. No query repeats that rule.

export interface StaffName {
  id: string;
  full_name: string;
  is_active: boolean;
  role_keys: string[];
}
export const staffDirectory = (db: ClientBase) => all<StaffName>(db, "SELECT * FROM app_private.staff_directory()");
export const nameOf = (staff: StaffName[], id: string | null) => staff.find((person) => person.id === id)?.full_name ?? "–";
export const staffOptions = (staff: StaffName[]) =>
  staff.filter((person) => person.is_active).map((person) => ({ value: person.id, label: person.full_name }));

export interface StudentRow {
  id: string;
  student_number: string;
  full_name: string;
  degree_level: string;
  case_status: string;
  intake: string | null;
  waiting_reviews: number;
  total: number;
}
export function listStudents(db: ClientBase, filter: { q?: string; status?: string; degree?: string; offset: number }) {
  return all<StudentRow>(db, `
    SELECT s.id, s.student_number, p.full_name, s.degree_level, s.case_status, s.intake,
      (SELECT count(*)::int FROM public.student_documents d WHERE d.student_id = s.id AND d.status = 'under_review') AS waiting_reviews,
      count(*) OVER ()::int AS total
    FROM public.students s JOIN public.profiles p ON p.id = s.profile_id
    WHERE ($1::text IS NULL OR position(lower($1) IN lower(p.full_name || ' ' || p.email || ' ' || s.student_number || ' ' || s.phone)) > 0)
      AND ($2::text IS NULL OR s.case_status = $2) AND ($3::text IS NULL OR s.degree_level = $3)
    ORDER BY s.created_at DESC, s.id LIMIT ${PAGE_SIZE} OFFSET $4`,
    [filter.q ?? null, filter.status ?? null, filter.degree ?? null, filter.offset]);
}

export interface StudentDetail {
  id: string;
  profile_id: string;
  student_number: string;
  full_name: string;
  email: string;
  phone: string;
  preferred_language: string;
  is_active: boolean;
  degree_level: "bachelor" | "master";
  field_of_study: string | null;
  intake: string | null;
  case_status: string;
  completed_at: Date | null;
  notes: string | null;
}
export const getStudent = (db: ClientBase, id: string) => one<StudentDetail>(db, `
  SELECT s.*, p.full_name, p.email, p.preferred_language, p.is_active
  FROM public.students s JOIN public.profiles p ON p.id = s.profile_id WHERE s.id = $1`, [id]);

export interface AssignmentRow {
  id: string;
  staff_id: string;
  responsibility: string;
  assigned_at: Date;
  unassigned_at: Date | null;
}
export const listAssignments = (db: ClientBase, studentId: string) => all<AssignmentRow>(db, `
  SELECT id, staff_id, responsibility, assigned_at, unassigned_at FROM public.student_assignments
  WHERE student_id = $1 ORDER BY unassigned_at DESC NULLS FIRST, assigned_at DESC`, [studentId]);

/** One status per module for the overview (FR-013). */
export interface ModuleSummary {
  documents_approved: number;
  documents_required: number;
  documents_waiting: number;
  applications: number;
  accepted: number;
  scholarships: number;
  pre_enrolment: string | null;
  appointment: string | null;
  summary: string | null;
  arrival_done: number;
  arrival_total: number;
}
export const getModules = (db: ClientBase, id: string) => one<ModuleSummary>(db, `
  SELECT
    (SELECT count(*)::int FROM public.student_documents WHERE student_id = $1 AND is_required AND status = 'approved') AS documents_approved,
    (SELECT count(*)::int FROM public.student_documents WHERE student_id = $1 AND is_required AND status <> 'not_required') AS documents_required,
    (SELECT count(*)::int FROM public.student_documents WHERE student_id = $1 AND status = 'under_review') AS documents_waiting,
    (SELECT count(*)::int FROM public.applications WHERE student_id = $1) AS applications,
    (SELECT count(*)::int FROM public.applications WHERE student_id = $1 AND status = 'accepted') AS accepted,
    (SELECT count(*)::int FROM public.scholarship_cases WHERE student_id = $1) AS scholarships,
    (SELECT status FROM public.pre_enrolments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1) AS pre_enrolment,
    (SELECT status FROM public.visa_appointments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1) AS appointment,
    (SELECT status FROM public.student_summaries WHERE student_id = $1 ORDER BY version_no DESC LIMIT 1) AS summary,
    (SELECT count(*)::int FROM public.arrival_checklist_items WHERE student_id = $1 AND status = 'done') AS arrival_done,
    (SELECT count(*)::int FROM public.arrival_checklist_items WHERE student_id = $1 AND status <> 'not_needed') AS arrival_total`, [id]);

export interface DocumentRow {
  id: string;
  document_key: string | null;
  custom_label: string | null;
  is_required: boolean;
  allowed_format: "pdf" | "image";
  status: string;
  needs_recognition: boolean;
  current_version_id: string | null;
  versions: {
    id: string; version_no: number; original_filename: string; uploaded_at: string; uploaded_on_behalf: boolean; purged: boolean;
    decision: string | null; reason_key: string | null; note: string | null;
  }[];
  steps: { id: string; step_key: string; status: string; reference: string | null; completed_on: string | null; note: string | null }[];
}
export const listDocuments = (db: ClientBase, studentId: string) => all<DocumentRow>(db, `
  SELECT d.id, t.key AS document_key, d.custom_label, d.is_required, d.allowed_format, d.status, d.needs_recognition, d.current_version_id,
    coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', v.id, 'version_no', v.version_no, 'original_filename', v.original_filename, 'uploaded_at', v.uploaded_at,
        'uploaded_on_behalf', v.uploaded_on_behalf, 'purged', v.purged_at IS NOT NULL,
        'decision', r.decision, 'reason_key', r.reason_key, 'note', r.note) ORDER BY v.version_no DESC)
      FROM public.document_versions v LEFT JOIN LATERAL (
        SELECT decision, reason_key, note FROM public.document_reviews WHERE document_version_id = v.id ORDER BY reviewed_at DESC LIMIT 1
      ) r ON true WHERE v.student_document_id = d.id), '[]') AS versions,
    coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'step_key', c.step_key, 'status', c.status, 'reference', c.reference, 'completed_on', c.completed_on, 'note', c.note)
        ORDER BY c.sort_order) FROM public.credential_steps c WHERE c.student_document_id = d.id), '[]') AS steps
  FROM public.student_documents d LEFT JOIN public.document_types t ON t.id = d.document_type_id
  WHERE d.student_id = $1 ORDER BY d.sort_order, d.created_at`, [studentId]);

const APPLICATION_FIELDS = `
  a.*, u.name AS university, c.name AS course, y.label AS year, i.label AS intake, i.deadline, i.source_url,
  p.full_name AS student_name, s.student_number
  FROM public.applications a JOIN public.universities u ON u.id = a.university_id JOIN public.courses c ON c.id = a.course_id
  JOIN public.academic_years y ON y.id = a.academic_year_id LEFT JOIN public.course_intakes i ON i.id = a.course_intake_id
  JOIN public.students s ON s.id = a.student_id JOIN public.profiles p ON p.id = s.profile_id`;
export interface ApplicationRow {
  id: string;
  student_id: string;
  student_name: string;
  student_number: string;
  university: string;
  course: string;
  year: string;
  intake: string | null;
  deadline: string | null;
  source_url: string | null;
  status: string;
  assigned_officer: string | null;
  internal_ref: string | null;
  external_ref: string | null;
  submitted_on: string | null;
  eligibility_letter_on: string | null;
  decision_on: string | null;
  notes: string | null;
  total: number;
}
export const listApplications = (db: ClientBase, filter: { studentId?: string; status?: string; offset?: number }) => all<ApplicationRow>(db, `
  SELECT count(*) OVER ()::int AS total, ${APPLICATION_FIELDS}
  WHERE ($1::uuid IS NULL OR a.student_id = $1) AND ($2::text IS NULL OR a.status = $2)
  ORDER BY a.created_at DESC, a.id LIMIT ${PAGE_SIZE} OFFSET $3`, [filter.studentId ?? null, filter.status ?? null, filter.offset ?? 0]);

export async function getApplication(db: ClientBase, id: string) {
  const application = await one<ApplicationRow>(db, `SELECT 1 AS total, ${APPLICATION_FIELDS} WHERE a.id = $1`, [id]);
  if (!application) return null;
  const visibility = await one<{
    visibility_mode: string; hide_university: boolean; hide_course: boolean; hide_reference: boolean; release_result: boolean; release_letters: boolean;
  }>(db, "SELECT * FROM public.application_visibility WHERE application_id = $1", [id]);
  const history = await all<{ id: string; from_status: string | null; to_status: string; changed_by: string | null; changed_at: Date }>(
    db, "SELECT * FROM public.application_status_history WHERE application_id = $1 ORDER BY changed_at DESC", [id]);
  const files = await all<{ id: string; file_kind: string; original_filename: string; uploaded_at: Date }>(
    db, "SELECT * FROM public.application_files WHERE application_id = $1 ORDER BY uploaded_at DESC", [id]);
  return { application, visibility: visibility!, history, files };
}

export interface YearRow {
  id: string; label: string; starts_on: string | null; ends_on: string | null; is_active: boolean; rules_notes: string | null; rules_source_url: string | null;
}
export const listYears = (db: ClientBase) => all<YearRow>(db, "SELECT * FROM public.academic_years ORDER BY label DESC");
export interface UniversityRow {
  id: string; name: string; city: string | null; region: string | null; website_url: string | null; notes: string | null;
}
export const listUniversities = (db: ClientBase) => all<UniversityRow>(db, "SELECT * FROM public.universities ORDER BY name");
export interface CourseRow {
  id: string; university_id: string; university: string; name: string; degree_level: string; language: string; website_url: string | null;
}
export const listCourses = (db: ClientBase) => all<CourseRow>(db, `
  SELECT c.*, u.name AS university FROM public.courses c JOIN public.universities u ON u.id = c.university_id ORDER BY u.name, c.name`);
export interface IntakeRow {
  id: string; course_id: string; course: string; university: string; degree_level: string; academic_year_id: string; year: string; label: string;
  opens_on: string | null; deadline: string | null; pre_evaluation_deadline: string | null; preenrolment_deadline: string | null;
  source_url: string | null; verified_on: string | null;
}
export const listIntakes = (db: ClientBase, degree?: string) => all<IntakeRow>(db, `
  SELECT i.*, c.name AS course, c.degree_level, u.name AS university, y.label AS year
  FROM public.course_intakes i JOIN public.courses c ON c.id = i.course_id JOIN public.universities u ON u.id = c.university_id
  JOIN public.academic_years y ON y.id = i.academic_year_id
  WHERE $1::text IS NULL OR c.degree_level = $1 ORDER BY y.label DESC, u.name, c.name`, [degree ?? null]);

export interface AuthorityRow { id: string; name: string; region: string | null; website_url: string | null; notes: string | null }
export const listAuthorities = (db: ClientBase) => all<AuthorityRow>(db, "SELECT * FROM public.scholarship_authorities ORDER BY name");
export interface ProgramRow {
  id: string; authority_id: string; authority: string; academic_year_id: string; year: string; name: string; opens_on: string | null;
  deadline: string | null; ranking_date: string | null; appeal_deadline: string | null; requirements: string | null;
  required_documents: string[]; source_url: string | null; verified_on: string | null;
}
export const listPrograms = (db: ClientBase) => all<ProgramRow>(db, `
  SELECT p.*, a.name AS authority, y.label AS year FROM public.scholarship_programs p
  JOIN public.scholarship_authorities a ON a.id = p.authority_id JOIN public.academic_years y ON y.id = p.academic_year_id
  ORDER BY y.label DESC, a.name, p.name`);
export interface CaseRow {
  id: string; program: string; authority: string; year: string; deadline: string | null; status: string; assigned_officer: string | null;
  external_ref: string | null; submitted_on: string | null; ranking_position: string | null; appeal_notes: string | null;
  result_notes: string | null; visible: boolean;
}
export const listCases = (db: ClientBase, studentId: string) => all<CaseRow>(db, `
  SELECT c.*, p.name AS program, p.deadline, a.name AS authority, y.label AS year FROM public.scholarship_cases c
  JOIN public.scholarship_programs p ON p.id = c.program_id JOIN public.scholarship_authorities a ON a.id = p.authority_id
  JOIN public.academic_years y ON y.id = p.academic_year_id WHERE c.student_id = $1 ORDER BY c.created_at DESC`, [studentId]);

export interface PreEnrolmentRow {
  id: string; university: string; course: string; status: string; universitaly_ref: string | null; submitted_on: string | null;
  validated_on: string | null; additional_request: string | null; student_note: string | null; supporting_storage_path: string | null; visible: boolean;
}
export const listPreEnrolments = (db: ClientBase, studentId: string) => all<PreEnrolmentRow>(db, `
  SELECT e.*, u.name AS university, c.name AS course FROM public.pre_enrolments e
  JOIN public.universities u ON u.id = e.university_id JOIN public.courses c ON c.id = e.course_id
  WHERE e.student_id = $1 ORDER BY e.created_at DESC`, [studentId]);
export const listAcceptedWithoutPreEnrolment = (db: ClientBase, studentId: string) =>
  all<{ id: string; university: string; course: string }>(db, `
  SELECT a.id, u.name AS university, c.name AS course FROM public.applications a
  JOIN public.universities u ON u.id = a.university_id JOIN public.courses c ON c.id = a.course_id
  WHERE a.student_id = $1 AND a.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM public.pre_enrolments e WHERE e.application_id = a.id)`, [studentId]);
export interface AppointmentRow {
  id: string; status: string; embassy: string | null; appointment_at: Date | null; location: string | null; reference: string | null;
  instructions: string | null; confirmation_path: string | null; released: boolean;
}
export const listAppointments = (db: ClientBase, studentId: string) =>
  all<AppointmentRow>(db, "SELECT * FROM public.visa_appointments WHERE student_id = $1 ORDER BY created_at DESC", [studentId]);
export interface SummaryRow { id: string; version_no: number; status: string; original_filename: string; notes: string | null; released_at: Date | null }
export const listSummaries = (db: ClientBase, studentId: string) =>
  all<SummaryRow>(db, "SELECT * FROM public.student_summaries WHERE student_id = $1 ORDER BY version_no DESC", [studentId]);
export interface ArrivalRow {
  id: string; item_key: string | null; title: string; instructions: string | null; status: string; owner_id: string | null;
  due_on: string | null; completion_notes: string | null; visible: boolean;
}
export const listArrivalItems = (db: ClientBase, studentId: string) =>
  all<ArrivalRow>(db, "SELECT * FROM public.arrival_checklist_items WHERE student_id = $1 ORDER BY sort_order, created_at", [studentId]);

export interface TaskRow {
  id: string; student_id: string | null; student_name: string | null; assigned_to: string | null; task_type: string; title: string;
  description: string | null; status: string; priority: string; due_at: Date | null; total: number;
}
export const listTasks = (
  db: ClientBase, filter: { studentId?: string; mine?: boolean; open?: boolean; offset?: number; limit?: number },
) => all<TaskRow>(db, `
  SELECT t.*, p.full_name AS student_name, count(*) OVER ()::int AS total
  FROM public.tasks t LEFT JOIN public.students s ON s.id = t.student_id LEFT JOIN public.profiles p ON p.id = s.profile_id
  WHERE ($1::uuid IS NULL OR t.student_id = $1) AND (NOT $2 OR t.assigned_to = app_private.current_app_user_id())
    AND (NOT $3 OR t.status IN ('open', 'in_progress'))
  ORDER BY (t.status IN ('open', 'in_progress')) DESC, array_position(ARRAY['urgent', 'high', 'normal', 'low'], t.priority), t.due_at NULLS LAST, t.created_at
  LIMIT $5 OFFSET $4`, [filter.studentId ?? null, filter.mine ?? false, filter.open ?? false, filter.offset ?? 0, filter.limit ?? PAGE_SIZE]);

export interface Dashboard {
  active: number; completed: number; reviews: number; open_tasks: number; overdue_tasks: number; unassigned_tasks: number;
  accepted: number; rejected: number; pending_applications: number; deadlines: number;
}
export const getDashboard = (db: ClientBase) => one<Dashboard>(db, `
  SELECT
    (SELECT count(*)::int FROM public.students WHERE case_status = 'active') AS active,
    (SELECT count(*)::int FROM public.students WHERE case_status = 'completed') AS completed,
    (SELECT count(*)::int FROM public.student_documents WHERE status = 'under_review') AS reviews,
    (SELECT count(*)::int FROM public.tasks WHERE status IN ('open', 'in_progress')) AS open_tasks,
    (SELECT count(*)::int FROM public.tasks WHERE status IN ('open', 'in_progress') AND due_at < now()) AS overdue_tasks,
    (SELECT count(*)::int FROM public.tasks WHERE status IN ('open', 'in_progress') AND assigned_to IS NULL) AS unassigned_tasks,
    (SELECT count(*)::int FROM public.applications WHERE status = 'accepted') AS accepted,
    (SELECT count(*)::int FROM public.applications WHERE status = 'rejected') AS rejected,
    (SELECT count(*)::int FROM public.applications WHERE status IN ('submitted', 'under_review', 'additional_information_requested')) AS pending_applications,
    (SELECT count(*)::int FROM public.applications a JOIN public.course_intakes i ON i.id = a.course_intake_id
      WHERE a.status IN ('planned', 'researching', 'preparing', 'waiting_for_documents', 'ready_to_submit')
        AND i.deadline BETWEEN current_date AND current_date + 14) AS deadlines`) as Promise<Dashboard>;

export const listWaitingReviews = (db: ClientBase) =>
  all<{ id: string; student_id: string; full_name: string; document_key: string | null; custom_label: string | null; uploaded_at: Date }>(db, `
  SELECT d.id, d.student_id, p.full_name, t.key AS document_key, d.custom_label, v.uploaded_at
  FROM public.student_documents d JOIN public.document_versions v ON v.id = d.current_version_id
  JOIN public.students s ON s.id = d.student_id JOIN public.profiles p ON p.id = s.profile_id
  LEFT JOIN public.document_types t ON t.id = d.document_type_id
  WHERE d.status = 'under_review' ORDER BY v.uploaded_at LIMIT 10`);
