import type { ClientBase } from "pg";
import { all, one } from "./shared";

// Students have no table access. These functions apply the visibility rules.

export interface MyProfile {
  student_id: string; student_number: string; full_name: string; email: string; phone: string; preferred_language: string;
  degree_level: string; field_of_study: string | null; intake: string | null; case_status: string;
}
export const myProfile = (db: ClientBase) => one<MyProfile>(db, "SELECT * FROM app_private.student_visible_profile()");

export interface MyDocument {
  id: string; document_key: string | null; custom_label: string | null; is_required: boolean; allowed_format: "pdf" | "image"; status: string;
  current_version_id: string | null; current_filename: string | null; rejection_reason_key: string | null; rejection_note: string | null;
  recognition_steps: { step_key: string; status: string; completed_on: string | null }[];
}
export const myDocuments = (db: ClientBase) =>
  all<MyDocument>(db, "SELECT *, student_document_id AS id FROM app_private.student_visible_documents()");

export interface MyApplication {
  id: string; academic_year_label: string; university_name: string | null; course_name: string | null; external_ref: string | null;
  visible_status: string; submitted_on: string | null; decision_on: string | null; files: { id: string; file_kind: string }[];
}
export async function myApplications(db: ClientBase) {
  const applications = await all<MyApplication>(db, "SELECT *, application_id AS id FROM app_private.student_visible_applications()");
  const hidden = await one<{ count: number }>(db, "SELECT app_private.student_hidden_preparation_count() AS count");
  return { applications, inPreparation: hidden!.count };
}

export const myScholarships = (db: ClientBase) =>
  all<{ id: string; authority_name: string; program_name: string; academic_year_label: string; status: string; submitted_on: string | null; ranking_position: string | null; result_notes: string | null }>(
    db, "SELECT *, case_id AS id FROM app_private.student_visible_scholarships()");
export const myPreEnrolments = (db: ClientBase) =>
  all<{ id: string; status: string; universitaly_ref: string | null; submitted_on: string | null; validated_on: string | null; additional_request: string | null; student_note: string | null; supporting_storage_path: string | null }>(
    db, "SELECT *, pre_enrolment_id AS id FROM app_private.student_visible_pre_enrolment()");
export const myAppointments = (db: ClientBase) =>
  all<{ id: string; status: string; embassy: string | null; appointment_at: Date | null; location: string | null; reference: string | null; instructions: string | null; confirmation_path: string | null }>(
    db, "SELECT *, appointment_id AS id FROM app_private.student_visible_appointments()");
export const mySummaries = (db: ClientBase) =>
  all<{ id: string; version_no: number; released_at: Date }>(db, "SELECT *, summary_id AS id FROM app_private.student_visible_summaries()");
export const myArrivalItems = (db: ClientBase) =>
  all<{ id: string; item_key: string | null; title: string; instructions: string | null; status: string; due_on: string | null; completed_on: string | null }>(
    db, "SELECT *, item_id AS id FROM app_private.student_visible_arrival_checklist()");
