"use server";

import type { ClientBase } from "pg";
import { z } from "zod";
import { ActionError, f, mustChange, staffAction } from "@/lib/actions";
import { insertRow, updateRow } from "@/lib/sql";
import { APPOINTMENT_STATUSES, ARRIVAL_ITEMS, ARRIVAL_STATUSES, PRE_ENROLMENT_STATUSES } from "@/lib/statuses";

/** Reads through RLS, so it also proves the caller may work with this student. */
async function studentOf(db: ClientBase, table: "pre_enrolments" | "visa_appointments", id: string): Promise<string> {
  const { rows } = await db.query<{ student_id: string }>(`SELECT student_id FROM public.${table} WHERE id = $1`, [id]);
  if (!rows[0]) throw new ActionError("forbidden");
  return rows[0].student_id;
}

export async function createPreEnrolment(formData: FormData) {
  const schema = z.object({ application_id: f.id });
  return staffAction("preenrolment.manage", schema, formData, async ({ db, session, input }) => {
    // The trigger copies student, university and course from the application (FR-035).
    await insertRow(db, "pre_enrolments", { ...input, assigned_officer: session.id, created_by: session.id });
  });
}

export async function updatePreEnrolment(formData: FormData) {
  const schema = z.object({
    id: f.id, status: z.enum(PRE_ENROLMENT_STATUSES), universitaly_ref: f.optional(100), submitted_on: f.date, validated_on: f.date,
    additional_request: f.optional(), student_note: f.optional(), visible: f.checkbox, file: f.file,
  });
  return staffAction("preenrolment.manage", schema, formData, async ({ db, input: { id, file, ...row }, store }) => {
    const stored = file && (await store(file, "pdf", `${await studentOf(db, "pre_enrolments", id)}/${id}`));
    await updateRow(db, "pre_enrolments", id, {
      ...row, ...(stored && { supporting_storage_bucket: stored.bucket, supporting_storage_path: stored.path }),
    });
  });
}

const appointment = z.object({
  status: z.enum(APPOINTMENT_STATUSES), embassy: f.optional(200), appointment_at: f.dateTime, location: f.optional(300),
  reference: f.optional(100), instructions: f.optional(), released: f.checkbox, file: f.file,
}).refine((value) => value.appointment_at || !["obtained", "rescheduled"].includes(value.status), { path: ["appointment_at"] });

export async function createAppointment(formData: FormData) {
  return staffAction("appointments.manage", z.object({ student_id: f.id }), formData, async ({ db, session, input }) => {
    await insertRow(db, "visa_appointments", { ...input, assigned_officer: session.id, created_by: session.id });
  });
}

export async function updateAppointment(formData: FormData) {
  return staffAction("appointments.manage", appointment.safeExtend({ id: f.id }), formData, async ({ db, input: { id, file, ...row }, store }) => {
    const stored = file && (await store(file, "pdf", `${await studentOf(db, "visa_appointments", id)}/${id}`));
    await updateRow(db, "visa_appointments", id, {
      ...row, ...(stored && { confirmation_bucket: stored.bucket, confirmation_path: stored.path }),
    });
  });
}

export async function uploadSummary(formData: FormData) {
  const schema = z.object({ student_id: f.id, notes: f.optional(), file: f.file });
  return staffAction("summaries.manage", schema, formData, async ({ db, session, input, store }) => {
    const { rows } = await db.query<{ next: number }>(
      `SELECT coalesce((SELECT max(version_no) FROM public.student_summaries WHERE student_id = s.id), 0) + 1 AS next
       FROM public.students AS s WHERE s.id = $1`, [input.student_id],
    );
    if (!rows[0]) throw new ActionError("forbidden");
    const file = await store(input.file, "pdf", `${input.student_id}/summaries`);
    await insertRow(db, "student_summaries", {
      student_id: input.student_id, version_no: rows[0].next, status: "draft", storage_bucket: file.bucket, storage_path: file.path,
      original_filename: file.filename, size_bytes: file.size, notes: input.notes, uploaded_by: session.id,
    });
    return { message: "uploaded" };
  });
}

export async function setSummaryStatus(formData: FormData) {
  const schema = z.object({ id: f.id, status: z.enum(["draft", "ready", "released"]) });
  return staffAction(["summaries.manage", "summaries.release"], schema, formData, async ({ db, session, input: { id, status } }) => {
    const released = status === "released";
    // The database refuses "released" without summaries.release.
    await updateRow(db, "student_summaries", id, {
      status, released_at: released ? new Date() : null, released_by: released ? session.id : null,
    });
  });
}

export async function addStandardArrivalItems(formData: FormData) {
  return staffAction("arrival_checklist.manage", z.object({ student_id: f.id }), formData, async ({ db, session, input }) => {
    mustChange(await db.query(
      `INSERT INTO public.arrival_checklist_items (student_id, item_key, title, owner_id, sort_order)
       SELECT $1, k.key, k.key, $3, k.position * 10 FROM unnest($2::text[]) WITH ORDINALITY AS k (key, position)
       WHERE NOT EXISTS (SELECT 1 FROM public.arrival_checklist_items AS i WHERE i.student_id = $1 AND i.item_key = k.key)`,
      [input.student_id, ARRIVAL_ITEMS, session.id],
    ));
  });
}

export async function addArrivalItem(formData: FormData) {
  const schema = z.object({ student_id: f.id, title: f.text(), instructions: f.optional(), due_on: f.date, visible: f.checkbox });
  return staffAction("arrival_checklist.manage", schema, formData, async ({ db, session, input }) => {
    await insertRow(db, "arrival_checklist_items", { ...input, owner_id: session.id });
  });
}

export async function updateArrivalItem(formData: FormData) {
  const schema = z.object({
    id: f.id, status: z.enum(ARRIVAL_STATUSES), instructions: f.optional(), due_on: f.date, completion_notes: f.optional(),
    owner_id: f.optionalId, visible: f.checkbox,
  });
  return staffAction("arrival_checklist.manage", schema, formData, ({ db, input: { id, ...row } }) =>
    updateRow(db, "arrival_checklist_items", id, { ...row, completed_on: row.status === "done" ? new Date().toISOString().slice(0, 10) : null }));
}
