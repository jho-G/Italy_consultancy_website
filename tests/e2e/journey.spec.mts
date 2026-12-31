import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { totpAt } from "../../lib/auth/crypto.ts";
import { checkPage, emailsTo, linkFor, login, open, pdfFile, setPasswordAndLogin, submit, submitOk, translator } from "./helpers.mts";

const OWNER_URL = "postgresql://postgres:postgres@127.0.0.1:54332/yg_test_e2e";

// One case from registration to arrival, with the three kinds of people (SRS section 14).
test("a student case from registration to arrival", async ({ browser, baseURL }, info) => {
  const locale = info.project.metadata.locale as string;
  const t = translator(locale);
  const tag = info.project.name;
  const people = { admin: `admin-${tag}@example.com`, officer: `officer-${tag}@example.com`, student: `student-${tag}@example.com`, other: `other-${tag}@example.com` };
  const names = { officer: `Officer ${tag}`, student: `Student ${tag}`, university: `University ${tag}`, course: `Course ${tag}`, year: `Y ${tag}` };
  const problems: string[] = [];
  const newPage = async () => {
    const page = await (await browser.newContext(info.project.use)).newPage();
    page.on("pageerror", (error) => problems.push(`${page.url()}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("Failed to load resource")) problems.push(`${page.url()}: ${message.text()}`);
    });
    return page;
  };
  const go = async (page: Page, path: string) => {
    await page.goto(`/${locale}${path}`);
    await checkPage(page);
  };
  const admin = await newPage();
  const officer = await newPage();
  const student = await newPage();

  await test.step("the first Super Admin must set up two-step login", async () => {
    const output = execFileSync("node", ["scripts/create-super-admin.mjs", people.admin, "Admin Person"], {
      encoding: "utf8", env: { ...process.env, ADMIN_DATABASE_URL: OWNER_URL, NEXTAUTH_URL: baseURL },
    });
    await setPasswordAndLogin(admin, t, output.match(/https?:\S+/)![0].replace("/en/", `/${locale}/`), people.admin);
    await admin.waitForURL(/\/mfa$/);
    await go(admin, "/staff");
    await expect(admin).toHaveURL(/\/mfa$/);
    const secret = (await admin.getByTestId("mfa-secret").innerText()).replace(/\s/g, "");
    const form = await submit(admin, t("mfa.turnOn"), { code: totpAt(secret, Math.floor(Date.now() / 30_000)) });
    await expect(form.locator("li")).toHaveCount(10);
    await form.getByRole("link", { name: t("mfa.codesDone") }).click();
    await expect(admin.getByRole("heading", { level: 1 })).toHaveText(t("nav.dashboard"));
  });

  await test.step("the admin creates an employee with several roles", async () => {
    await go(admin, "/staff/employees/new");
    const roles = ["counselor", "document_officer", "admission_officer", "scholarship_officer", "visa_officer"].map((key) => t(`roles.${key}`));
    await submit(admin, t("employees.create"), { full_name: names.officer, email: people.officer, preferred_language: locale, "roles[]": roles });
    await admin.waitForURL(/employees\/[0-9a-f-]{36}$/);
    await checkPage(admin);
    await setPasswordAndLogin(officer, t, await linkFor(people.officer, locale), people.officer);
    await officer.waitForURL(/\/staff$/);
    await checkPage(officer);
  });

  await test.step("the employee fills the university and scholarship lists", async () => {
    await go(officer, "/staff/directory");
    await open(officer, t("directory.addYear"));
    await submitOk(officer.locator("section").nth(0), t, t("common.add"), { label: names.year, starts_on: "2027-09-01" });
    await open(officer, t("directory.addUniversity"));
    await submitOk(officer.locator("section").nth(1), t, t("common.add"), { name: names.university, city: "Pisa" });
    await open(officer, t("directory.addCourse"));
    await submitOk(officer.locator("section").nth(2), t, t("common.add"), { university_id: names.university, name: names.course, degree_level: "bachelor", language: "English" });
    await open(officer, t("directory.addIntake"));
    await submitOk(officer.locator("section").nth(3), t, t("common.add"), { course_id: names.university, academic_year_id: names.year, label: "Main", deadline: "2027-05-01" });
    await go(officer, "/staff/scholarships");
    await open(officer, t("scholarships.addAuthority"));
    await submitOk(officer.locator("section").nth(0), t, t("common.add"), { name: `Authority ${tag}` });
    await open(officer, t("scholarships.addProgram"));
    await submitOk(officer.locator("section").nth(1), t, t("common.add"), { authority_id: `Authority ${tag}`, academic_year_id: names.year, name: `Grant ${tag}`, required_documents: "ISEE\nPassport" });
    await checkPage(officer);
  });

  let studentUrl = "";
  await test.step("the admin registers a student, who sets a password", async () => {
    await go(admin, "/staff/students/new");
    const student1 = { full_name: names.student, email: people.student, phone: "+251900000001", preferred_language: locale, degree_level: "bachelor", counselor: names.officer };
    await submit(admin, t("students.create"), student1);
    await admin.waitForURL(/students\/[0-9a-f-]{36}$/);
    studentUrl = new URL(admin.url()).pathname.replace(/^\/\w+/, "");
    await checkPage(admin);
    await go(admin, "/staff/students/new");
    const duplicate = await submit(admin, t("students.create"), student1);
    await expect(duplicate.getByRole("status")).toHaveText(t("errors.duplicate"));

    await setPasswordAndLogin(student, t, await linkFor(people.student, locale), people.student);
    await student.waitForURL(/\/student$/);
    await checkPage(student);
    await expect(student.locator("#next-step + p")).toHaveText(t("nextStep.upload_document", { count: 5 }));
  });

  const transcript = t("documentTypes.high_school_transcript");
  const card = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: transcript }) });
  await test.step("a document is refused, corrected and approved", async () => {
    await go(student, "/student/documents");
    const bad = await submit(card(student), t("documents.upload"), { file: { name: "transcript.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") } });
    await expect(bad.getByRole("status")).toHaveText(t("errors.file_wrong_type"));
    await submit(card(student), t("documents.upload"), { file: await pdfFile("transcript.pdf") });
    await expect(card(student).getByText(t("status.under_review"), { exact: true })).toBeVisible();

    await go(officer, "/staff");
    await officer.getByRole("link", { name: names.student }).first().click();
    await officer.waitForURL(/tab=documents/);
    await checkPage(officer);
    await open(card(officer), t("documents.reject"));
    await submit(card(officer), t("documents.reject"), { reason_key: "blurry", note: "Page two" }, false);
    await expect(card(officer).getByText(t("status.rejected"), { exact: true }).first()).toBeVisible();

    await go(student, "/student/documents");
    await expect(card(student)).toContainText(t("reasons.blurry"));
    await expect(card(student)).toContainText("Page two");
    await submit(card(student), t("documents.upload"), { file: await pdfFile("transcript-2.pdf") });
    await expect(card(student).getByText(t("status.under_review"), { exact: true })).toBeVisible();

    await officer.reload();
    await submit(card(officer), t("documents.approve"), {}, true);
    await expect(card(officer).getByText(t("status.approved"), { exact: true }).first()).toBeVisible();
    await submit(card(officer), t("documents.startRecognition"));
    await expect(card(officer).getByText(t("steps.translation"))).toBeVisible();
    await go(student, "/student/documents");
    await expect(card(student).getByText(t("status.approved"), { exact: true })).toBeVisible();
    await expect(card(student).getByText(t("steps.translation"))).toBeVisible();
  });

  let fileUrl = "";
  await test.step("files open only for the right people", async () => {
    fileUrl = (await card(student).getByRole("link").first().getAttribute("href"))!;
    const own = await student.request.get(fileUrl);
    expect(own.headers()["content-type"]).toBe("application/pdf");
    expect((await own.body()).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await officer.request.get(fileUrl)).ok()).toBe(true);
    const stranger = await newPage();
    expect((await stranger.request.get(fileUrl)).status()).toBe(404);

    await go(admin, "/staff/students/new");
    await submit(admin, t("students.create"), { full_name: `Other ${tag}`, email: people.other, phone: "1", preferred_language: locale, degree_level: "master", counselor: names.officer });
    await admin.waitForURL(/students\/[0-9a-f-]{36}$/);
    await setPasswordAndLogin(stranger, t, await linkFor(people.other, locale), people.other);
    await stranger.waitForURL(/\/student$/);
    expect((await stranger.request.get(fileUrl)).status()).toBe(404);
    // Deactivating the account ends the open session at once.
    await submit(admin, t("employees.deactivate"), {}, true);
    await expect(admin.getByRole("button", { name: t("employees.activate"), exact: true })).toBeVisible();
    await stranger.goto(`/${locale}/student/documents`);
    await expect(stranger).toHaveURL(/\/login$/);
    await login(stranger, t, people.other);
    await expect(stranger.getByRole("status")).toHaveText(t("errors.login_failed"));
  });

  let applicationUrl = "";
  await test.step("the student sees an application only as far as it is released", async () => {
    await go(officer, `${studentUrl}?tab=applications`);
    await open(officer, t("applications.new"));
    await submit(officer, t("applications.new"), { course_intake_id: names.university });
    await officer.waitForURL(/applications\/[0-9a-f-]{36}$/);
    applicationUrl = new URL(officer.url()).pathname.replace(/^\/\w+/, "");
    await checkPage(officer);
    await go(student, "/student/applications");
    await expect(student.getByText(t("applications.inPreparation", { count: 1 }))).toBeVisible();
    await expect(student.getByText(names.university)).toHaveCount(0);

    const setStatus = async (status: string) => {
      await go(officer, applicationUrl);
      await open(officer, t("common.edit"));
      await submitOk(officer, t, t("common.save"), { status, submitted_on: "2027-03-01" });
    };
    await setStatus("submitted");
    await student.reload();
    await expect(student.getByRole("heading", { name: names.university })).toBeVisible();
    await setStatus("accepted");
    await open(officer, t("applications.addLetter"));
    await submitOk(officer, t, t("documents.upload"), { file_kind: "acceptance_letter", file: await pdfFile("letter.pdf") }, { message: "uploaded" });
    await student.reload();
    await expect(student.getByText(t("status.accepted"), { exact: true })).toHaveCount(0);
    await expect(student.getByText(t("letters.acceptance_letter"), { exact: true })).toHaveCount(0);

    // The employee cannot release it. The admin can.
    await expect(officer.getByRole("checkbox", { name: t("fields.release_result") })).toHaveCount(0);
    await go(admin, applicationUrl);
    await submitOk(admin, t, t("common.save"), { release_result: true, release_letters: true }, { confirm: true });
    await student.reload();
    await expect(student.getByText(t("status.accepted"), { exact: true })).toBeVisible();
    const letter = await student.getByRole("link", { name: t("letters.acceptance_letter") }).getAttribute("href");
    expect((await student.request.get(letter!)).headers()["content-type"]).toBe("application/pdf");
  });

  await test.step("scholarship, enrolment request, appointment and summary", async () => {
    await go(officer, `${studentUrl}?tab=scholarships`);
    await open(officer, t("scholarships.newCase"));
    await submitOk(officer, t, t("scholarships.newCase"), { program_id: `Grant ${tag}` });
    await open(officer, t("common.edit"));
    await submitOk(officer, t, t("common.save"), { status: "submitted", visible: true });

    await go(officer, `${studentUrl}?tab=visa`);
    await submit(officer, t("visa.newAppointment"));
    await expect(officer.getByText(t("status.not_scheduled"), { exact: true }).first()).toBeVisible();
    const appointment = officer.locator("section").nth(1);
    await open(appointment, t("common.edit"));
    const early = await submit(appointment, t("common.save"), { status: "obtained", appointment_at: "2027-08-02T09:30", embassy: "Addis Ababa" });
    await expect(early.getByRole("status")).toHaveText(t("errors.needs_validated"));
    await submit(officer, t("visa.startPreEnrolment", { university: names.university }));
    const enrolment = officer.locator("section").nth(0);
    await open(enrolment, t("common.edit"));
    await submitOk(enrolment, t, t("common.save"), { status: "validated", universitaly_ref: "UNI-1", visible: true });
    await submitOk(appointment, t, t("common.save"), { status: "obtained", appointment_at: "2027-08-02T09:30", embassy: "Addis Ababa", released: true, file: await pdfFile("slot.pdf") });

    const summary = officer.locator("section").nth(2);
    await open(summary, t("visa.newSummary"));
    await submitOk(summary, t, t("documents.upload"), { file: await pdfFile("summary.pdf") }, { message: "uploaded" });
    await go(student, "/student/progress");
    await expect(student.getByText(t("status.validated"), { exact: true }).first()).toBeVisible();
    await expect(student.getByText("9:30")).toBeVisible();
    await expect(student.getByText(t("documents.version", { number: 1 }))).toHaveCount(0);
    await submit(summary, t("visa.release"), {}, true);
    await expect(summary.getByText(t("status.released"), { exact: true })).toBeVisible();
    await checkPage(officer);
    await student.reload();
    await expect(student.getByText(t("documents.version", { number: 1 }))).toBeVisible();
  });

  await test.step("arrival items and tasks", async () => {
    await go(officer, `${studentUrl}?tab=arrival`);
    await submit(officer, t("arrival.addStandard"));
    const row = officer.getByRole("row").filter({ hasText: t("arrivalItems.tax_code") }).or(officer.locator("tr").filter({ hasText: t("arrivalItems.tax_code") })).first();
    await open(row, t("common.edit"));
    await checkPage(officer);
    await submitOk(row, t, t("common.save"), { status: "in_progress", visible: true });
    await go(student, "/student/progress");
    await expect(student.getByText(t("arrivalItems.tax_code"), { exact: true })).toBeVisible();
    await expect(student.getByText(t("arrivalItems.housing"), { exact: true })).toHaveCount(0);
    await go(officer, `${studentUrl}?tab=tasks`);
    await open(officer, t("tasks.new"));
    await submitOk(officer, t, t("tasks.new"), { title: `Call ${tag}`, priority: "high" });
    await expect(officer.getByText(`Call ${tag}`)).toBeVisible();
    await checkPage(officer);
  });

  await test.step("notifications and emails never say what changed", async () => {
    await go(student, "/student/notifications");
    await expect(student.getByText(t("events.document_rejected")).first()).toBeVisible();
    await submit(student, t("notifications.markRead"));
    await expect(student.getByRole("button", { name: t("notifications.markRead") })).toHaveCount(0);
    await expect.poll(async () => (await emailsTo(people.student)).filter((email) => email.subject === t("emails.update.subject")).length).toBeGreaterThan(3);
    const updates = (await emailsTo(people.student)).filter((email) => email.subject === t("emails.update.subject"));
    expect(new Set(updates.map((email) => email.text)).size).toBe(1);
    expect(JSON.stringify(updates)).not.toContain(names.university);
  });

  await test.step("permissions hold on every page and route", async () => {
    await student.goto(`/${locale}/staff/students`);
    await expect(student).toHaveURL(/\/student$/);
    await go(officer, "/staff/roles");
    await expect(officer).toHaveURL(/denied=1/);
    expect((await officer.request.get("/api/exports/students")).status()).toBe(403);
    expect((await student.request.get("/api/exports/students")).status()).toBe(401);
    expect((await student.request.post("/api/jobs/daily")).status()).toBe(401);
    const jobs = await student.request.post("/api/jobs/daily", { headers: { Authorization: "Bearer test-only-cron-secret-test-only-cron" } });
    expect(await jobs.json()).toMatchObject({ orphans_removed: 0, emails_failed: 0 });
  });

  await test.step("every admin page opens", async () => {
    for (const path of ["", "/students", "/applications", "/tasks", "/directory", "/scholarships", "/notifications", "/employees", "/roles", "/reports", "/audit", "/settings"]) {
      await go(admin, `/staff${path}`);
    }
    for (const tab of ["overview", "documents", "applications", "scholarships", "visa", "arrival", "tasks"]) await go(admin, `${studentUrl}?tab=${tab}`);
    await go(admin, "/account/security");
    const csv = await admin.request.get("/api/exports/students");
    expect(await csv.text()).toContain(names.student);
    await go(admin, "/staff/audit?action=export");
    await expect(admin.locator("tbody tr").first()).toContainText("export");
    await go(admin, "/staff/settings");
    await open(admin, t("backups.record"));
    await submitOk(admin, t, t("backups.record"), { backup_type: "full", status: "succeeded" });
  });

  await test.step("the case is completed and the password reset ends the session", async () => {
    await go(officer, studentUrl);
    await submit(officer, t("students.complete"), {}, true);
    await expect(officer.getByRole("button", { name: t("students.reopen"), exact: true })).toBeVisible();
    await go(student, "/student/documents");
    await expect(student.locator("input[type=file]")).toHaveCount(0);

    const visitor = await newPage();
    await go(visitor, "/forgot-password");
    await submitOk(visitor, t, t("auth.sendLink"), { email: people.student }, { message: "reset_sent" });
    await setPasswordAndLogin(visitor, t, await linkFor(people.student, locale, 2), people.student, "a completely new password");
    await visitor.waitForURL(/\/student$/);
    await student.goto(`/${locale}/student`);
    await expect(student).toHaveURL(/\/login$/);
    await visitor.getByRole("button", { name: t("nav.logout") }).click();
    await visitor.waitForURL(/\/login$/);
  });

  expect(problems).toEqual([]);
});
