"use server";

import type { ClientBase } from "pg";
import { z } from "zod";
import { ActionError, f, mustChange, staffAction, type ActionResult } from "@/lib/actions";
import { issueToken, resetMfa, type TokenPurpose } from "@/lib/auth/accounts";
import { sendAuthEmail } from "@/lib/email";
import { insertRow, updateRow } from "@/lib/sql";

const RESPONSIBILITIES = ["counselor", "document", "admission", "scholarship", "visa"] as const;
interface Recipient {
  id: string;
  email: string;
  preferred_language: string;
  createdBy: string;
}

/** The account stays even if the email fails. Staff can send the link again. */
async function sendLink(result: ActionResult, to: Recipient | undefined, purpose: TokenPurpose): Promise<ActionResult> {
  if (!result.ok || !to) return result;
  try {
    await sendAuthEmail(to, purpose, await issueToken(to.id, purpose, to.createdBy));
    return { ...result, message: "link_sent" };
  } catch (error) {
    console.error("[email] link failed:", error);
    return result.redirectTo ? { ...result, redirectTo: `${result.redirectTo}?emailFailed=1` } : { ok: false, error: "email_failed" };
  }
}

const language = z.enum(["en", "am"]);

export async function createEmployee(formData: FormData) {
  let to: Recipient | undefined;
  const schema = z.object({
    full_name: f.text(), email: f.email, phone: f.optional(30), preferred_language: language, roles: z.array(f.id).min(1),
  });
  const result = await staffAction("employees.manage", schema, formData, async ({ db, session, input }) => {
    const { roles, ...profile } = input;
    const id = await insertRow(db, "profiles", { ...profile, kind: "staff" });
    for (const role_id of roles) await insertRow(db, "user_roles", { user_id: id, role_id, assigned_by: session.id });
    to = { ...profile, id, createdBy: session.id };
    return { redirectTo: `/staff/employees/${id}` };
  });
  return sendLink(result, to, "invite");
}

export async function updateAccount(formData: FormData) {
  let to: Recipient | undefined;
  const schema = z.object({ id: f.id, full_name: f.text(), email: f.email, phone: f.optional(30), preferred_language: language });
  const result = await staffAction("employees.manage", schema, formData, async ({ db, session, input: { id, ...profile } }) => {
    const { rows } = await db.query<{ email: string }>("SELECT email FROM public.profiles WHERE id = $1 FOR UPDATE", [id]);
    await updateRow(db, "profiles", id, profile);
    // A new address ends the old sessions and links, so it needs a fresh link.
    if (rows[0] && rows[0].email !== profile.email) to = { ...profile, id, createdBy: session.id };
  });
  return sendLink(result, to, "invite");
}

export async function setAccountActive(formData: FormData) {
  const schema = z.object({ id: f.id, active: z.enum(["yes", "no"]) });
  return staffAction("employees.manage", schema, formData, async ({ db, session, input: { id, active } }) => {
    if (id === session.id) throw new ActionError("not_yourself");
    const isActive = active === "yes";
    await updateRow(db, "profiles", id, { is_active: isActive, deactivated_at: isActive ? null : new Date() });
    return { message: isActive ? "account_active" : "account_inactive" };
  });
}

export async function setEmployeeRoles(formData: FormData) {
  const schema = z.object({ id: f.id, roles: z.array(f.id).min(1) });
  return staffAction("roles.manage", schema, formData, async ({ db, session, input: { id, roles } }) => {
    // Nobody can remove their own admin access, so one super admin always remains.
    if (id === session.id) throw new ActionError("not_yourself");
    await db.query("DELETE FROM public.user_roles WHERE user_id = $1 AND NOT (role_id = ANY($2::uuid[]))", [id, roles]);
    await db.query(
      `INSERT INTO public.user_roles (user_id, role_id, assigned_by) SELECT $1, unnest($2::uuid[]), $3 ON CONFLICT DO NOTHING`,
      [id, roles, session.id],
    );
  });
}

export async function setRolePermissions(formData: FormData) {
  const schema = z.object({ id: f.id, permissions: z.array(f.id).default([]) });
  return staffAction("roles.manage", schema, formData, async ({ db, input: { id, permissions } }) => {
    const { rows } = await db.query<{ key: string }>("SELECT key FROM public.roles WHERE id = $1", [id]);
    if (!rows[0] || rows[0].key === "super_admin") throw new ActionError("forbidden");
    await db.query("DELETE FROM public.role_permissions WHERE role_id = $1 AND NOT (permission_id = ANY($2::uuid[]))", [id, permissions]);
    await db.query(
      "INSERT INTO public.role_permissions (role_id, permission_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING", [id, permissions],
    );
  });
}

/** Sends a setup link to someone without a password yet, otherwise a reset link. */
export async function sendAccessLink(formData: FormData) {
  let to: Recipient | undefined;
  const schema = z.object({ id: f.id, purpose: z.enum(["invite", "password_reset"]) });
  let purpose: TokenPurpose = "invite";
  const permissions = ["employees.manage", "students.create", "students.update"];
  const result = await staffAction(permissions, schema, formData, async ({ db, session, input }) => {
    // Without employees.manage, only accounts of students in scope.
    const { rows } = await db.query<Omit<Recipient, "createdBy">>(
      `SELECT p.id, p.email, p.preferred_language FROM public.profiles AS p
       WHERE p.id = $1 AND p.is_active AND (p.kind = 'student' OR app_private.has_permission('employees.manage'))
         AND (p.kind = 'staff' OR EXISTS (SELECT 1 FROM public.students AS s WHERE s.profile_id = p.id))`,
      [input.id],
    );
    if (!rows[0]) throw new ActionError("forbidden");
    to = { ...rows[0], createdBy: session.id };
    purpose = input.purpose;
  });
  return sendLink(result, to, purpose);
}

export async function resetEmployeeMfa(formData: FormData) {
  let target: { id: string; actor: string } | undefined;
  const result = await staffAction("employees.manage", z.object({ id: f.id }), formData, async ({ db, session, input }) => {
    if (input.id === session.id) throw new ActionError("not_yourself");
    const { rows } = await db.query<{ allowed: boolean }>("SELECT app_private.can_manage_account($1) AS allowed", [input.id]);
    if (!rows[0]?.allowed) throw new ActionError("forbidden");
    target = { id: input.id, actor: session.id };
  });
  if (result.ok && target) await resetMfa(target.id, target.actor);
  return result;
}

export async function createStudent(formData: FormData) {
  let to: Recipient | undefined;
  const schema = z.object({
    full_name: f.text(), email: f.email, phone: f.text(30), preferred_language: language,
    degree_level: z.enum(["bachelor", "master"]), field_of_study: f.optional(200), intake: f.optional(100), counselor: f.id,
  });
  const result = await staffAction("students.create", schema, formData, async ({ db, session, input }) => {
    const profile = { full_name: input.full_name, email: input.email, phone: input.phone, preferred_language: input.preferred_language };
    const profile_id = await insertRow(db, "profiles", { ...profile, kind: "student" });
    const { rows } = await db.query<{ number: string }>("SELECT app_private.next_student_number() AS number");
    // A database trigger adds the checklist for the degree level.
    const id = await insertRow(db, "students", {
      profile_id, student_number: rows[0]!.number, phone: input.phone, degree_level: input.degree_level,
      field_of_study: input.field_of_study, intake: input.intake, created_by: session.id,
    });
    await insertRow(db, "student_assignments", {
      student_id: id, staff_id: input.counselor, responsibility: "counselor", assigned_by: session.id,
    });
    to = { ...profile, id: profile_id, createdBy: session.id };
    return { redirectTo: `/staff/students/${id}` };
  });
  return sendLink(result, to, "invite");
}

export async function updateStudent(formData: FormData) {
  const schema = z.object({
    id: f.id, full_name: f.text(), phone: f.text(30), field_of_study: f.optional(200), intake: f.optional(100), notes: f.optional(),
  });
  return staffAction("students.update", schema, formData, async ({ db, input: { id, full_name, ...student } }) => {
    await updateRow(db, "students", id, student);
    mustChange(await db.query(
      "UPDATE public.profiles SET full_name = $2, phone = $3 WHERE id = (SELECT profile_id FROM public.students WHERE id = $1)",
      [id, full_name, student.phone],
    ));
  });
}

export async function setCaseStatus(formData: FormData) {
  const schema = z.object({ id: f.id, case_status: z.enum(["active", "completed"]) });
  return staffAction("students.complete", schema, formData, ({ db, input: { id, case_status } }) =>
    updateRow(db, "students", id, { case_status }));
}

const activeAssignment = (db: ClientBase, id: string, by: string) =>
  db.query(
    "UPDATE public.student_assignments SET unassigned_at = now(), unassigned_by = $2 WHERE id = $1 AND unassigned_at IS NULL", [id, by],
  );

/** Adds an employee. With `replaces`, the previous one is ended in the same step. */
export async function assignStaff(formData: FormData) {
  const schema = z.object({ student_id: f.id, staff_id: f.id, responsibility: z.enum(RESPONSIBILITIES), replaces: f.optionalId });
  return staffAction("students.assign", schema, formData, async ({ db, session, input: { replaces, ...assignment } }) => {
    await insertRow(db, "student_assignments", { ...assignment, assigned_by: session.id });
    if (replaces) mustChange(await activeAssignment(db, replaces, session.id));
  });
}

export async function unassignStaff(formData: FormData) {
  return staffAction("students.assign", z.object({ id: f.id }), formData, async ({ db, session, input }) =>
    mustChange(await activeAssignment(db, input.id, session.id)));
}
