"use server";

import { z } from "zod";
import { ActionError, f, mustChange, staffAction, studentAction, type ActionResult } from "@/lib/actions";
import { getReadySession } from "@/lib/auth/session";
import { runDailyJobs } from "@/lib/jobs";
import { insertRow, updateRow } from "@/lib/sql";
import { PRIORITIES, TASK_STATUSES } from "@/lib/statuses";
import { removeFiles } from "@/lib/storage";
import { listPurgeableVersions } from "@/lib/queries/admin";

export async function createTask(formData: FormData) {
  const schema = z.object({
    title: f.text(), description: f.optional(), student_id: f.optionalId, assigned_to: f.optionalId, priority: z.enum(PRIORITIES), due_on: f.date,
  });
  return staffAction("tasks.manage", schema, formData, async ({ db, session, input: { due_on, ...task } }) => {
    await insertRow(db, "tasks", { ...task, due_at: due_on && `${due_on}T17:00:00+03:00`, task_type: "manual", created_by: session.id });
  });
}

export async function updateTask(formData: FormData) {
  const schema = z.object({ id: f.id, status: z.enum(TASK_STATUSES) });
  return staffAction([], schema, formData, ({ db, input: { id, status } }) =>
    updateRow(db, "tasks", id, { status, completed_at: status === "done" ? new Date() : null }));
}

export async function markStaffNotificationsRead(formData: FormData) {
  return staffAction([], z.object({}), formData, async ({ db }) => {
    await db.query("UPDATE public.notifications SET read_at = now() WHERE read_at IS NULL");
  });
}

export async function markMyNotificationsRead(formData: FormData) {
  return studentAction(z.object({}), formData, async ({ db }) => {
    await db.query(
      `SELECT app_private.student_mark_notification_read(notification_id)
       FROM app_private.student_visible_notifications() WHERE read_at IS NULL`,
    );
  });
}

/** Language for emails. The page language comes from the address. */
export async function setMyLanguage(formData: FormData): Promise<ActionResult> {
  const schema = z.object({ language: z.enum(["en", "am"]) });
  if (await getReadySession("student")) {
    return studentAction(schema, formData, async ({ db, input }) => {
      await db.query("SELECT app_private.student_set_language($1)", [input.language]);
    });
  }
  return staffAction([], schema, formData, ({ db, session, input }) =>
    updateRow(db, "profiles", session.id, { preferred_language: input.language }));
}

export async function recordBackup(formData: FormData) {
  const schema = z.object({
    backup_type: z.enum(["database", "storage", "full", "restore_drill"]), status: z.enum(["succeeded", "failed"]),
    location: f.optional(300), notes: f.optional(),
  });
  return staffAction("settings.manage", schema, formData, async ({ db, session, input }) => {
    await insertRow(db, "ops_backup_log", { ...input, completed_at: new Date(), recorded_by: session.id });
  });
}

/** Deletes files older than the current and previous version, once a backup holds them (FR-023). */
export async function purgeOldVersions(formData: FormData): Promise<ActionResult> {
  return staffAction("settings.manage", z.object({}), formData, async ({ db }) => {
    const versions = await listPurgeableVersions(db);
    if (versions.length === 0) throw new ActionError("nothing_to_do");
    mustChange(await db.query("UPDATE public.document_versions SET purged_at = now() WHERE id = ANY($1::uuid[])", [versions.map(({ id }) => id)]));
    for (const bucket of new Set(versions.map((version) => version.storage_bucket))) {
      await removeFiles(bucket, versions.filter((version) => version.storage_bucket === bucket).map((version) => version.storage_path));
    }
  });
}

export async function runJobsNow(formData: FormData): Promise<ActionResult> {
  const allowed = await staffAction("settings.manage", z.object({}), formData, async () => {});
  if (!allowed.ok) return allowed;
  await runDailyJobs();
  return { ok: true, message: "jobs_done" };
}
