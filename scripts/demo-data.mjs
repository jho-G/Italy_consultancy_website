// Invented people and cases for the demo site. Nobody here is a real person.
// University and scholarship names are real, but every date and result is made up.
import { createHash } from "node:crypto";

export const BUCKET = "yg-italy-docs";

const STAFF = [
  { key: "admin", name: "Selam Tadesse", email: "admin@demo.example", roles: ["director"] },
  { key: "hana", name: "Hana Bekele", email: "employee@demo.example", roles: ["counselor", "document_officer", "admission_officer"] },
  { key: "dawit", name: "Dawit Mekonnen", email: "dawit@demo.example", roles: ["document_officer"] },
  { key: "ruth", name: "Ruth Alemu", email: "ruth@demo.example", roles: ["admission_officer"] },
  { key: "yonas", name: "Yonas Girma", email: "yonas@demo.example", roles: ["scholarship_officer"] },
  { key: "marta", name: "Marta Haile", email: "marta@demo.example", roles: ["visa_officer"] },
];

const UNIVERSITIES = [
  ["sapienza", "Sapienza University of Rome", "Rome", "Lazio", "Computer Science", "bachelor", 9],
  ["bologna", "University of Bologna", "Bologna", "Emilia-Romagna", "Economics and Finance", "bachelor", 12],
  ["padua", "University of Padua", "Padua", "Veneto", "Biomedical Engineering", "bachelor", 40],
  ["turin", "University of Turin", "Turin", "Piedmont", "Business Administration", "master", 6],
  ["pisa", "University of Pisa", "Pisa", "Tuscany", "Data Science", "master", 55],
  ["milan", "University of Milan", "Milan", "Lombardy", "Public Health", "master", 30],
];

const AUTHORITIES = [
  ["lazio", "LazioDiSCo", "Lazio", "Lazio regional scholarship"],
  ["ergo", "ER.GO", "Emilia-Romagna", "Emilia-Romagna regional scholarship"],
  ["edisu", "EDISU Piemonte", "Piedmont", "Piedmont regional scholarship"],
  ["toscana", "DSU Toscana", "Tuscany", "Tuscany regional scholarship"],
];

// docs: a = approved, r = under review, x = rejected, m = missing, in checklist order of the required documents.
// apps: [university, status]. The remaining fields are optional later steps.
const STUDENTS = [
  { name: "Abel Tesfaye", degree: "bachelor", field: "Computer Science", docs: "rrmmm" },
  { name: "Bethlehem Assefa", login: "student", degree: "bachelor", field: "Economics", docs: "axrmm" },
  { name: "Caleb Worku", degree: "master", field: "Data Science", docs: "ammmmmmm" },
  { name: "Eden Getachew", degree: "bachelor", field: "Biomedical Engineering", docs: "aaaar" },
  { name: "Fitsum Abebe", degree: "master", field: "Public Health", docs: "aaaraaam", apps: [["milan", "waiting_for_documents"]] },
  { name: "Hiwot Demissie", degree: "bachelor", field: "Computer Science", docs: "aaaaa", apps: [["sapienza", "ready_to_submit"], ["bologna", "preparing"]] },
  { name: "Kidus Lemma", degree: "master", field: "Business Administration", docs: "aaaaaaaa", apps: [["turin", "preparing"]], scholarship: ["edisu", "preparing"] },
  { name: "Liya Solomon", degree: "bachelor", field: "Economics", docs: "aaaaa", apps: [["bologna", "submitted"], ["sapienza", "under_review"]] },
  { name: "Mahlet Yilma", degree: "master", field: "Data Science", docs: "aaaaaaaa", apps: [["pisa", "under_review"], ["turin", "rejected"]], scholarship: ["toscana", "submitted"] },
  { name: "Natnael Desta", degree: "bachelor", field: "Biomedical Engineering", docs: "aaaaa", apps: [["padua", "additional_information_requested"]] },
  { name: "Rahel Mulugeta", degree: "bachelor", field: "Computer Science", docs: "aaaaa", apps: [["sapienza", "accepted"], ["padua", "rejected"]], enrolment: "submitted", scholarship: ["lazio", "under_review"] },
  { name: "Samuel Kebede", degree: "master", field: "Business Administration", docs: "aaaaaaaa", apps: [["turin", "accepted"]], enrolment: "validated", appointment: "request_in_progress", scholarship: ["edisu", "eligible"] },
  { name: "Tsion Wolde", degree: "bachelor", field: "Economics", docs: "aaaaa", apps: [["bologna", "accepted"]], enrolment: "validated", appointment: "obtained", scholarship: ["ergo", "provisional_ranking"] },
  { name: "Yared Fikru", degree: "master", field: "Data Science", docs: "aaaaaaaa", apps: [["pisa", "accepted"]], enrolment: "completed", appointment: "completed", scholarship: ["toscana", "completed"], done: true },
  { name: "Zewditu Negash", degree: "bachelor", field: "Computer Science", docs: "aaaaa", apps: [["sapienza", "accepted"]], enrolment: "completed", appointment: "completed", scholarship: ["lazio", "completed"], done: true },
];

const REQUIRED = {
  bachelor: ["high_school_transcript", "passport_or_national_id", "photo", "english_proficiency", "university_entrance_score"],
  master: ["bachelor_transcript", "temporary_bachelor_degree", "passport_or_national_id", "photo", "english_proficiency", "cv", "motivation_letter", "recommendation_letters"],
};

// [title, student number or null, priority, days until due, assigned to, status]
const TASKS = [
  ["Call the family about the missing transcript page", 2, "urgent", -2, "hana", "open"],
  ["Check the passport expiry date", 1, "high", 0, "hana", "in_progress"],
  ["Explain the document checklist by phone", 3, "normal", 2, "hana", "open"],
  ["Review the motivation letter draft", 7, "normal", 3, "hana", "open"],
  ["Send the missing syllabus to the university", 10, "high", 1, "ruth", "open"],
  ["Confirm the income documents for the scholarship", 7, "high", 4, "yonas", "open"],
  ["Prepare the embassy file", 13, "urgent", 2, "marta", "in_progress"],
  ["Ask the embassy for an appointment date", 12, "high", -1, "marta", "open"],
  ["Plan the information evening for new students", null, "low", 10, null, "open"],
  ["Collect feedback from arrived students", null, "low", 14, "hana", "open"],
];

/** The same name always gives the same id, so links keep working after a reset. */
export function id(name) {
  const hex = createHash("sha256").update(`yg-italy-demo:${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const text = (value) => (value === null || value === undefined ? "NULL" : `'${String(value).replaceAll("'", "''")}'`);
const day = (days) => `current_date + (${days})`;
const at = (days) => `now() + interval '${days} days'`;
const label = (key) => key.replaceAll("_", " ");

/** Every sample file the demo needs, and the SQL that describes them. */
export function buildDemo({ passwordHashes }) {
  const files = [];
  const sql = [];
  const add = (statement) => sql.push(`${statement};`);
  const actAs = (key) => add(`SELECT set_config('app.user_id', '${id(`staff:${key}`)}', true)`);

  for (const person of STAFF) {
    const userId = id(`staff:${person.key}`);
    add(`INSERT INTO public.profiles (id, email, full_name, kind) VALUES ('${userId}', ${text(person.email)}, ${text(person.name)}, 'staff')`);
    for (const role of person.roles) add(`INSERT INTO public.user_roles (user_id, role_id) SELECT '${userId}', id FROM public.roles WHERE key = ${text(role)}`);
    if (passwordHashes[person.key]) add(`INSERT INTO app_auth.credentials (user_id, password_hash) VALUES ('${userId}', ${text(passwordHashes[person.key])})`);
  }
  // Only on the demo site: a Director who can do everything, so no two-step login is needed.
  add(`INSERT INTO public.role_permissions (role_id, permission_id)
    SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p WHERE r.key = 'director' ON CONFLICT DO NOTHING`);

  actAs("admin");
  const year = id("year");
  add(`INSERT INTO public.academic_years (id, label, is_active) VALUES ('${year}', '2027/2028', true)`);
  for (const [key, name, city, region, course, degree, deadline] of UNIVERSITIES) {
    add(`INSERT INTO public.universities (id, name, city, region) VALUES ('${id(`uni:${key}`)}', ${text(name)}, ${text(city)}, ${text(region)})`);
    add(`INSERT INTO public.courses (id, university_id, name, degree_level) VALUES ('${id(`course:${key}`)}', '${id(`uni:${key}`)}', ${text(course)}, '${degree}')`);
    add(`INSERT INTO public.course_intakes (id, course_id, academic_year_id, label, opens_on, deadline)
      VALUES ('${id(`intake:${key}`)}', '${id(`course:${key}`)}', '${year}', 'Autumn intake (sample dates)', ${day(-60)}, ${day(deadline)})`);
  }
  AUTHORITIES.forEach(([key, name, region, program], index) => {
    add(`INSERT INTO public.scholarship_authorities (id, name, region) VALUES ('${id(`auth:${key}`)}', ${text(name)}, ${text(region)})`);
    add(`INSERT INTO public.scholarship_programs (id, authority_id, academic_year_id, name, opens_on, deadline, ranking_date, requirements)
      VALUES ('${id(`program:${key}`)}', '${id(`auth:${key}`)}', '${year}', ${text(program)}, ${day(-20)}, ${day(25 + index * 7)}, ${day(80 + index * 7)}, 'Sample requirements for the demo.')`);
  });

  STUDENTS.forEach((student, index) => {
    const number = index + 1;
    const studentId = id(`student:${number}`);
    const profileId = id(`profile:${number}`);
    const started = -(75 - number * 2);
    const email = student.login ? `${student.login}@demo.example` : `${student.name.toLowerCase().replace(" ", ".")}@student.example`;
    actAs("admin");
    add(`INSERT INTO public.profiles (id, email, full_name, kind) VALUES ('${profileId}', ${text(email)}, ${text(student.name)}, 'student')`);
    if (student.login) add(`INSERT INTO app_auth.credentials (user_id, password_hash) VALUES ('${profileId}', ${text(passwordHashes[student.login])})`);
    add(`INSERT INTO public.students (id, profile_id, student_number, phone, degree_level, field_of_study, intake, created_by, created_at)
      VALUES ('${studentId}', '${profileId}', 'ITA-2027-${String(number).padStart(4, "0")}', '+251 900 000 0${String(number).padStart(2, "0")}', '${student.degree}', ${text(student.field)}, '2027/2028', '${id("staff:admin")}', ${at(started)})`);
    // Hana, the demo employee, looks after most students.
    const team = [[number % 5 === 4 ? "ruth" : "hana", "admission"], [number % 4 === 3 ? "dawit" : "hana", "document"], ["hana", "counselor"]];
    if (student.scholarship) team.push(["yonas", "scholarship"]);
    if (student.enrolment) team.push(["marta", "visa"]);
    for (const [who, responsibility] of team) {
      add(`INSERT INTO public.student_assignments (student_id, staff_id, responsibility, assigned_by, assigned_at)
        VALUES ('${studentId}', '${id(`staff:${who}`)}', '${responsibility}', '${id("staff:admin")}', ${at(started)})`);
    }

    REQUIRED[student.degree].forEach((type, position) => {
      const state = student.docs[position];
      if (state === "m") return;
      const isPhoto = type === "photo";
      const versionId = id(`version:${number}:${type}`);
      const path = `demo/${number}/${type}.${isPhoto ? "png" : "pdf"}`;
      const reviewer = id(`staff:${team[1][0]}`);
      files.push({ path, kind: isPhoto ? "photo" : "pdf", title: label(type), person: student.name });
      const document = `(SELECT d.id FROM public.student_documents d JOIN public.document_types t ON t.id = d.document_type_id WHERE d.student_id = '${studentId}' AND t.key = '${type}')`;
      const uploaded = state === "a" ? at(started + 3 + position) : at(-(position + number % 3) - 0.2);
      add(`INSERT INTO public.document_versions (id, student_document_id, student_id, version_no, storage_bucket, storage_path, original_filename, mime_type, size_bytes, page_count, uploaded_by, uploaded_at)
        SELECT '${versionId}', ${document}, '${studentId}', 1, '${BUCKET}', '${path}', '${type}.${isPhoto ? "png" : "pdf"}', '${isPhoto ? "image/png" : "application/pdf"}', ${isPhoto ? 4000 : 1500}, ${isPhoto ? "NULL" : 1}, '${profileId}', ${uploaded}`);
      add(`UPDATE public.student_documents SET current_version_id = '${versionId}', status = 'under_review' WHERE id = ${document}`);
      if (state === "r") return;
      const decision = state === "a" ? "approved" : "rejected";
      add(`SELECT set_config('app.user_id', '${reviewer}', true)`);
      add(`INSERT INTO public.document_reviews (document_version_id, student_document_id, student_id, reviewer_id, decision, reason_key, note)
        SELECT '${versionId}', ${document}, '${studentId}', '${reviewer}', '${decision}', ${state === "x" ? "'blurry', 'The second page cannot be read. Please scan it again.'" : "NULL, NULL"}`);
      add(`UPDATE public.student_documents SET status = '${decision}' WHERE id = ${document}`);
    });

    (student.apps ?? []).forEach(([university, status], position) => {
      const applicationId = id(`application:${number}:${position}`);
      const sent = ["submitted", "under_review", "additional_information_requested", "accepted", "rejected"].includes(status);
      const decided = status === "accepted" || status === "rejected";
      const officer = id(`staff:${team[0][0]}`);
      add(`SELECT set_config('app.user_id', '${officer}', true)`);
      add(`INSERT INTO public.applications (id, student_id, academic_year_id, university_id, course_id, course_intake_id, assigned_officer, status, submitted_on, decision_on, created_by)
        VALUES ('${applicationId}', '${studentId}', '${year}', '${id(`uni:${university}`)}', '${id(`course:${university}`)}', '${id(`intake:${university}`)}', '${officer}', 'preparing', ${sent ? day(-25) : "NULL"}, ${decided ? day(-8) : "NULL"}, '${officer}')`);
      if (sent) add(`UPDATE public.applications SET status = 'submitted' WHERE id = '${applicationId}'`);
      if (status !== "preparing" && status !== "submitted") add(`UPDATE public.applications SET status = '${status}' WHERE id = '${applicationId}'`);
      if (decided) add(`UPDATE public.application_visibility SET release_result = true WHERE application_id = '${applicationId}'`);
    });

    actAs("marta");
    if (student.enrolment) {
      const validated = student.enrolment !== "submitted";
      add(`INSERT INTO public.pre_enrolments (application_id, student_id, university_id, course_id, assigned_officer, status, universitaly_ref, submitted_on, validated_on, visible)
        SELECT id, student_id, university_id, course_id, '${id("staff:marta")}', '${student.enrolment}', 'UNI-DEMO-${number}', ${day(-6)}, ${validated ? day(-3) : "NULL"}, true FROM public.applications WHERE id = '${id(`application:${number}:0`)}'`);
    }
    if (student.appointment) {
      const booked = student.appointment === "obtained" ? at(3) : student.appointment === "completed" ? at(-1) : "NULL";
      add(`INSERT INTO public.visa_appointments (student_id, assigned_officer, status, embassy, appointment_at, released)
        VALUES ('${studentId}', '${id("staff:marta")}', '${student.appointment}', 'Embassy of Italy, Addis Ababa', ${booked === "NULL" ? "NULL" : `date_trunc('day', ${booked}) + interval '7 hours'`}, ${student.appointment !== "request_in_progress"})`);
    }
    if (student.scholarship) {
      const [program, status] = student.scholarship;
      actAs("yonas");
      add(`INSERT INTO public.scholarship_cases (student_id, program_id, assigned_officer, status, visible, created_by)
        VALUES ('${studentId}', '${id(`program:${program}`)}', '${id("staff:yonas")}', '${status}', true, '${id("staff:yonas")}')`);
    }
    if (student.appointment) {
      ["Book the flight", "Arrange the first week of housing", "Apply for the residence permit"].forEach((title, order) => {
        const status = student.done ? "done" : order === 0 ? "in_progress" : "pending";
        add(`INSERT INTO public.arrival_checklist_items (student_id, title, status, owner_id, due_on, completed_on, visible, sort_order)
          VALUES ('${studentId}', ${text(title)}, '${status}', '${id("staff:hana")}', ${day(student.done ? -1 : 20 + order * 5)}, ${student.done ? day(-1) : "NULL"}, true, ${order + 1})`);
      });
    }
    if (student.done) {
      actAs("hana");
      add(`UPDATE public.students SET case_status = 'completed', completed_at = now(), completed_by = '${id("staff:hana")}' WHERE id = '${studentId}'`);
    }
  });

  actAs("admin");
  for (const [title, student, priority, due, who, status] of TASKS) {
    add(`INSERT INTO public.tasks (student_id, assigned_to, task_type, title, status, priority, due_at, created_by)
      VALUES (${student ? `'${id(`student:${student}`)}'` : "NULL"}, ${who ? `'${id(`staff:${who}`)}'` : "NULL"}, 'manual', ${text(title)}, '${status}', '${priority}', ${at(due)}, '${id("staff:admin")}')`);
  }
  add(`INSERT INTO app_private.student_number_counters (year, last_number) VALUES (2027, ${STUDENTS.length}) ON CONFLICT (year) DO UPDATE SET last_number = EXCLUDED.last_number`);
  // Emails are never sent from the demo. A few notifications stay unread, as in normal use.
  add("DELETE FROM public.email_outbox");
  add(`UPDATE public.notifications n SET read_at = now() WHERE id NOT IN (
    SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY recipient_id ORDER BY created_at DESC, id) AS position FROM public.notifications) AS latest WHERE position <= 3)`);

  return { files, sql: sql.join("\n") };
}

/**
 * Empties the database and fills it again, in one transaction. It stops unless
 * the database carries the demo marker, which real sites never have.
 */
export function resetSql(seed) {
  return `BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE key = 'demo.site' AND value = 'true'::jsonb) THEN
    RAISE EXCEPTION 'This is not the demo database. Nothing was changed.';
  END IF;
END $$;
TRUNCATE public.profiles, public.academic_years, public.universities, public.scholarship_authorities CASCADE;
TRUNCATE app_auth.login_attempts;
INSERT INTO public.app_settings (key, value, description) VALUES ('demo.site', 'true', 'Marks the demo database. The demo reset refuses to run without it.') ON CONFLICT (key) DO NOTHING;
${seed}
COMMIT;`;
}
