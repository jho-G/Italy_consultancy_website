"use server";

import { z } from "zod";
import { ActionError, f, staffAction } from "@/lib/actions";
import { insertRow, saveRow, updateRow } from "@/lib/sql";
import { APPLICATION_STATUSES, LETTER_KINDS, SCHOLARSHIP_STATUSES } from "@/lib/statuses";

const id = f.id.optional();

export async function saveYear(formData: FormData) {
  const schema = z.object({
    id, label: f.text(50), starts_on: f.date, ends_on: f.date, is_active: f.checkbox, rules_notes: f.optional(), rules_source_url: f.url,
  });
  return staffAction("universities.manage", schema, formData, async ({ db, input: { id: rowId, ...row } }) => {
    await saveRow(db, "academic_years", rowId, row);
  });
}

export async function saveUniversity(formData: FormData) {
  const schema = z.object({ id, name: f.text(), city: f.optional(100), region: f.optional(100), website_url: f.url, notes: f.optional() });
  return staffAction("universities.manage", schema, formData, async ({ db, input: { id: rowId, ...row } }) => {
    await saveRow(db, "universities", rowId, row);
  });
}

export async function saveCourse(formData: FormData) {
  const schema = z.object({
    id, university_id: f.id, name: f.text(), degree_level: z.enum(["bachelor", "master"]), language: f.text(50), website_url: f.url,
  });
  return staffAction("universities.manage", schema, formData, async ({ db, input: { id: rowId, ...row } }) => {
    await saveRow(db, "courses", rowId, row);
  });
}

export async function saveIntake(formData: FormData) {
  const schema = z.object({
    id, course_id: f.id, academic_year_id: f.id, label: f.text(50), opens_on: f.date, deadline: f.date,
    pre_evaluation_deadline: f.date, preenrolment_deadline: f.date, source_url: f.url, verified_on: f.date,
  });
  return staffAction("universities.manage", schema, formData, async ({ db, input: { id: rowId, ...row } }) => {
    await saveRow(db, "course_intakes", rowId, row);
  });
}

export async function createApplication(formData: FormData) {
  const schema = z.object({ student_id: f.id, course_intake_id: f.id, assigned_officer: f.optionalId });
  return staffAction("applications.manage", schema, formData, async ({ db, session, input }) => {
    const { rows } = await db.query<{ course_id: string; academic_year_id: string; university_id: string }>(
      `SELECT i.course_id, i.academic_year_id, c.university_id FROM public.course_intakes AS i
       JOIN public.courses AS c ON c.id = i.course_id WHERE i.id = $1`, [input.course_intake_id],
    );
    if (!rows[0]) throw new ActionError("rule");
    const applicationId = await insertRow(db, "applications", { ...input, ...rows[0], created_by: session.id });
    return { redirectTo: `/staff/applications/${applicationId}` };
  });
}

export async function updateApplication(formData: FormData) {
  const schema = z.object({
    id: f.id, status: z.enum(APPLICATION_STATUSES), assigned_officer: f.optionalId, internal_ref: f.optional(100), external_ref: f.optional(100),
    submitted_on: f.date, eligibility_letter_on: f.date, decision_on: f.date, notes: f.optional(),
  });
  return staffAction("applications.manage", schema, formData, ({ db, input: { id: rowId, ...row } }) =>
    updateRow(db, "applications", rowId, row));
}

export async function setVisibility(formData: FormData) {
  const schema = z.object({
    id: f.id, visibility_mode: z.enum(["auto", "released", "hidden"]), hide_university: f.checkbox, hide_course: f.checkbox,
    hide_reference: f.checkbox, release_result: f.checkbox, release_letters: f.checkbox,
  });
  return staffAction("applications.visibility", schema, formData, ({ db, session, input: { id: rowId, ...row } }) =>
    updateRow(db, "application_visibility", rowId, { ...row, updated_by: session.id }, "application_id"));
}

export async function uploadLetter(formData: FormData) {
  const schema = z.object({ id: f.id, file_kind: z.enum(LETTER_KINDS), file: f.file });
  return staffAction("applications.manage", schema, formData, async ({ db, session, input, store }) => {
    const { rows } = await db.query<{ student_id: string }>("SELECT student_id FROM public.applications WHERE id = $1", [input.id]);
    if (!rows[0]) throw new ActionError("forbidden");
    const file = await store(input.file, "pdf", `${rows[0].student_id}/${input.id}`);
    await insertRow(db, "application_files", {
      application_id: input.id, student_id: rows[0].student_id, file_kind: input.file_kind, storage_bucket: file.bucket,
      storage_path: file.path, original_filename: file.filename, mime_type: file.mime, size_bytes: file.size, uploaded_by: session.id,
    });
    return { message: "uploaded" };
  });
}

export async function saveAuthority(formData: FormData) {
  const schema = z.object({ id, name: f.text(), region: f.optional(100), website_url: f.url, notes: f.optional() });
  return staffAction("scholarships.manage", schema, formData, async ({ db, input: { id: rowId, ...row } }) => {
    await saveRow(db, "scholarship_authorities", rowId, row);
  });
}

export async function saveProgram(formData: FormData) {
  const schema = z.object({
    id, authority_id: f.id, academic_year_id: f.id, name: f.text(), opens_on: f.date, deadline: f.date, ranking_date: f.date,
    appeal_deadline: f.date, requirements: f.optional(), required_documents: f.optional(), source_url: f.url, verified_on: f.date,
  });
  return staffAction("scholarships.manage", schema, formData, async ({ db, input: { id: rowId, required_documents, ...row } }) => {
    const documents = (required_documents ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
    await saveRow(db, "scholarship_programs", rowId, { ...row, required_documents: documents });
  });
}

export async function createScholarshipCase(formData: FormData) {
  const schema = z.object({ student_id: f.id, program_id: f.id, assigned_officer: f.optionalId });
  return staffAction("scholarships.manage", schema, formData, async ({ db, session, input }) => {
    await insertRow(db, "scholarship_cases", { ...input, created_by: session.id });
  });
}

export async function updateScholarshipCase(formData: FormData) {
  const schema = z.object({
    id: f.id, status: z.enum(SCHOLARSHIP_STATUSES), assigned_officer: f.optionalId, external_ref: f.optional(100), submitted_on: f.date,
    ranking_position: f.optional(50), appeal_notes: f.optional(), result_notes: f.optional(), visible: f.checkbox,
  });
  return staffAction("scholarships.manage", schema, formData, ({ db, input: { id: rowId, ...row } }) =>
    updateRow(db, "scholarship_cases", rowId, row));
}
