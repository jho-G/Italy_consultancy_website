import type { ClientBase } from "pg";
import { PAGE_SIZE } from "@/lib/portal";
import { all, one } from "./shared";

export interface EmployeeRow {
  id: string; full_name: string; email: string; phone: string | null; is_active: boolean; preferred_language: string; role_ids: string[]; role_keys: string[]; total: number;
}
const EMPLOYEE = `
  SELECT p.id, p.full_name, p.email, p.phone, p.is_active, p.preferred_language, count(*) OVER ()::int AS total,
    ARRAY(SELECT ur.role_id FROM public.user_roles ur WHERE ur.user_id = p.id)::text[] AS role_ids,
    ARRAY(SELECT r.key FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = p.id ORDER BY r.key) AS role_keys
  FROM public.profiles p WHERE p.kind = 'staff'`;
export const listEmployees = (db: ClientBase, offset: number) =>
  all<EmployeeRow>(db, `${EMPLOYEE} ORDER BY p.is_active DESC, p.full_name LIMIT ${PAGE_SIZE} OFFSET $1`, [offset]);
export const getEmployee = (db: ClientBase, id: string) => one<EmployeeRow>(db, `${EMPLOYEE} AND p.id = $1`, [id]);

/** Work that needs a new owner when someone leaves (FR-004). */
export const getOpenWork = (db: ClientBase, id: string) => all<{ id: string; student_id: string; full_name: string; responsibility: string }>(db, `
  SELECT a.id, a.student_id, p.full_name, a.responsibility FROM public.student_assignments a
  JOIN public.students s ON s.id = a.student_id JOIN public.profiles p ON p.id = s.profile_id
  WHERE a.staff_id = $1 AND a.unassigned_at IS NULL ORDER BY p.full_name`, [id]);
export const countOpenTasks = async (db: ClientBase, id: string) =>
  (await one<{ count: number }>(db, "SELECT count(*)::int AS count FROM public.tasks WHERE assigned_to = $1 AND status IN ('open', 'in_progress')", [id]))!.count;

export interface RoleRow { id: string; key: string; portal: string; permission_ids: string[] }
export const listRoles = (db: ClientBase) => all<RoleRow>(db, `
  SELECT r.id, r.key, r.portal, ARRAY(SELECT rp.permission_id FROM public.role_permissions rp WHERE rp.role_id = r.id)::text[] AS permission_ids
  FROM public.roles r ORDER BY r.portal, r.created_at, r.key`);
export const listPermissions = (db: ClientBase) => all<{ id: string; key: string }>(db, "SELECT id, key FROM public.permissions ORDER BY key");

export interface AuditRow {
  id: string; actor_id: string | null; action: string; table_name: string | null; record_id: string | null; changes: object; metadata: object; created_at: Date; total: number;
}
export const listAudit = (db: ClientBase, filter: { action?: string; table?: string; actor?: string; offset: number }) => all<AuditRow>(db, `
  SELECT a.*, count(*) OVER ()::int AS total FROM public.audit_log a
  WHERE ($1::text IS NULL OR a.action = $1) AND ($2::text IS NULL OR a.table_name = $2) AND ($3::uuid IS NULL OR a.actor_id = $3)
  ORDER BY a.id DESC LIMIT ${PAGE_SIZE} OFFSET $4`, [filter.action ?? null, filter.table ?? null, filter.actor ?? null, filter.offset]);

/** Counts per status for each module, limited to what the caller may see. */
export const getReport = (db: ClientBase) => all<{ id: string; module: string; status: string; count: number }>(db, `
  SELECT module || ':' || status AS id, module, status, count(*)::int AS count FROM (
    SELECT 'students' AS module, case_status AS status, 1 AS position FROM public.students
    UNION ALL SELECT 'documents', status, 2 FROM public.student_documents
    UNION ALL SELECT 'applications', status, 3 FROM public.applications
    UNION ALL SELECT 'scholarships', status, 4 FROM public.scholarship_cases
    UNION ALL SELECT 'preEnrolment', status, 5 FROM public.pre_enrolments
    UNION ALL SELECT 'appointments', status, 6 FROM public.visa_appointments
    UNION ALL SELECT 'tasks', status, 7 FROM public.tasks
  ) AS rows GROUP BY module, status, position ORDER BY position, count DESC`);

export const getWorkload = (db: ClientBase) => all<{ id: string; full_name: string; students: number; tasks: number }>(db, `
  SELECT d.id, d.full_name,
    (SELECT count(DISTINCT a.student_id)::int FROM public.student_assignments a WHERE a.staff_id = d.id AND a.unassigned_at IS NULL) AS students,
    (SELECT count(*)::int FROM public.tasks t WHERE t.assigned_to = d.id AND t.status IN ('open', 'in_progress')) AS tasks
  FROM app_private.staff_directory() d WHERE d.is_active ORDER BY students DESC, d.full_name`);

export interface BackupRow { id: string; backup_type: string; status: string; location: string | null; notes: string | null; started_at: Date }
export const listBackups = (db: ClientBase) => all<BackupRow>(db, "SELECT * FROM public.ops_backup_log ORDER BY started_at DESC LIMIT 10");

export const getStorageUse = (db: ClientBase) => one<{ files: number; megabytes: number }>(db, `
  SELECT count(*)::int AS files, round(coalesce(sum(size_bytes), 0) / 1048576.0, 1)::float AS megabytes FROM (
    SELECT size_bytes FROM public.document_versions WHERE purged_at IS NULL
    UNION ALL SELECT size_bytes FROM public.application_files UNION ALL SELECT size_bytes FROM public.student_summaries
  ) AS files`);

/** Older than the current and previous version, and uploaded before the last good file backup. */
export const listPurgeableVersions = (db: ClientBase) => all<{ id: string; storage_bucket: string; storage_path: string }>(db, `
  SELECT v.id, v.storage_bucket, v.storage_path FROM public.document_versions v
  WHERE v.purged_at IS NULL
    AND v.version_no < (SELECT max(m.version_no) - 1 FROM public.document_versions m WHERE m.student_document_id = v.student_document_id)
    AND v.uploaded_at < (SELECT max(b.started_at) FROM public.ops_backup_log b WHERE b.status = 'succeeded' AND b.backup_type IN ('storage', 'full'))
  LIMIT 200`);

const EXPORTS = {
  students: `SELECT s.student_number, p.full_name, p.email, s.phone, s.degree_level, s.field_of_study, s.intake, s.case_status, s.created_at
    FROM public.students s JOIN public.profiles p ON p.id = s.profile_id ORDER BY s.student_number`,
  applications: `SELECT s.student_number, u.name AS university, c.name AS course, y.label AS academic_year, a.status, a.submitted_on, a.decision_on
    FROM public.applications a JOIN public.students s ON s.id = a.student_id JOIN public.universities u ON u.id = a.university_id
    JOIN public.courses c ON c.id = a.course_id JOIN public.academic_years y ON y.id = a.academic_year_id ORDER BY s.student_number, a.created_at`,
  scholarships: `SELECT s.student_number, t.name AS authority, g.name AS program, c.status, c.submitted_on, c.ranking_position
    FROM public.scholarship_cases c JOIN public.students s ON s.id = c.student_id JOIN public.scholarship_programs g ON g.id = c.program_id
    JOIN public.scholarship_authorities t ON t.id = g.authority_id ORDER BY s.student_number, c.created_at`,
};
export type ExportName = keyof typeof EXPORTS;
export const exportNames = Object.keys(EXPORTS) as ExportName[];
export const runExport = (db: ClientBase, name: ExportName) => all<Record<string, unknown>>(db, EXPORTS[name]);
