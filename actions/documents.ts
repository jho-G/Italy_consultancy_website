"use server";

import { z } from "zod";
import { ActionError, f, mustChange, staffAction, studentAction, type ActionContext } from "@/lib/actions";
import { IMAGE_MAX_BYTES, PDF_MAX_BYTES } from "@/lib/files";
import { insertRow, updateRow } from "@/lib/sql";

const uploadSchema = z.object({ id: f.id, file: f.file });

/** Shared by students and officers. The database decides again who may upload. */
async function upload({ db, session, input, store }: ActionContext<z.output<typeof uploadSchema>>) {
  const { rows } = await db.query<{ student_id: string; allowed_format: "pdf" | "image"; status: string }>(
    session.kind === "student"
      ? `SELECT app_private.current_student_id() AS student_id, allowed_format, status
         FROM app_private.student_visible_documents() WHERE student_document_id = $1`
      : "SELECT student_id, allowed_format, status FROM public.student_documents WHERE id = $1",
    [input.id],
  );
  const item = rows[0];
  if (!item) throw new ActionError("forbidden");
  if (item.status !== "missing" && item.status !== "rejected") throw new ActionError("document_locked");
  const file = await store(input.file, item.allowed_format, `${item.student_id}/${input.id}`);
  await db.query("SELECT app_private.submit_document_version($1, $2, $3, $4, $5, $6, $7, $8)", [
    input.id, file.bucket, file.path, file.filename, file.mime, file.size, file.pages, file.sha256,
  ]);
  return { message: "uploaded" };
}

export async function uploadMyDocument(formData: FormData) {
  return studentAction(uploadSchema, formData, upload);
}

export async function uploadForStudent(formData: FormData) {
  return staffAction("documents.upload_for_student", uploadSchema, formData, upload);
}

const REASONS = ["blurry", "page_missing", "cut_off", "wrong_document", "expired", "not_readable", "other"] as const;

export async function reviewDocument(formData: FormData) {
  const schema = z.object({
    id: f.id, version_id: f.id, decision: z.enum(["approved", "rejected"]), reason_key: z.enum(REASONS).optional(), note: f.optional(500),
  }).refine((value) => value.decision === "approved" || value.reason_key, { path: ["reason_key"] });
  return staffAction("documents.review", schema, formData, async ({ db, session, input }) => {
    const rejected = input.decision === "rejected";
    // The version the officer looked at must still be the current one.
    mustChange(await db.query(
      `INSERT INTO public.document_reviews
         (document_version_id, student_document_id, student_id, reviewer_id, decision, reason_key, note)
       SELECT id, student_document_id, student_id, $3, $4, $5, $6 FROM public.document_versions WHERE id = $1 AND student_document_id = $2`,
      [input.version_id, input.id, session.id, input.decision, rejected ? input.reason_key : null, rejected ? input.note : null],
    ));
    await updateRow(db, "student_documents", input.id, { status: input.decision });
  });
}

export async function addDocumentItem(formData: FormData) {
  const schema = z.object({ student_id: f.id, custom_label: f.text(), allowed_format: z.enum(["pdf", "image"]), is_required: f.checkbox });
  return staffAction("checklist.manage", schema, formData, async ({ db, input }) => {
    await insertRow(db, "student_documents", { ...input, max_size_bytes: input.allowed_format === "pdf" ? PDF_MAX_BYTES : IMAGE_MAX_BYTES });
  });
}

export async function setDocumentNeeded(formData: FormData) {
  const schema = z.object({ id: f.id, needed: z.enum(["yes", "no"]) });
  return staffAction("checklist.manage", schema, formData, async ({ db, input }) => {
    const [from, to] = input.needed === "yes" ? ["not_required", "missing"] : ["missing", "not_required"];
    mustChange(await db.query("UPDATE public.student_documents SET status = $3 WHERE id = $1 AND status = $2", [input.id, from, to]));
  });
}

export async function startRecognition(formData: FormData) {
  return staffAction("recognition.manage", z.object({ id: f.id }), formData, async ({ db, session, input }) => {
    mustChange(await db.query(
      `INSERT INTO public.credential_steps (student_document_id, student_id, step_key, sort_order, updated_by)
       SELECT d.id, d.student_id, s.step_key, s.sort_order, $2
       FROM public.student_documents AS d CROSS JOIN public.credential_step_templates AS s WHERE d.id = $1
       ON CONFLICT (student_document_id, step_key) DO NOTHING`,
      [input.id, session.id],
    ));
  });
}

export async function updateRecognitionStep(formData: FormData) {
  const schema = z.object({
    id: f.id, status: z.enum(["pending", "in_progress", "done", "blocked", "not_needed"]),
    reference: f.optional(200), completed_on: f.date, note: f.optional(500),
  });
  return staffAction("recognition.manage", schema, formData, ({ db, session, input: { id, ...step } }) =>
    updateRow(db, "credential_steps", id, { ...step, updated_by: session.id }));
}
