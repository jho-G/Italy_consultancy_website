import type { ClientBase } from "pg";
import { createApplication, createScholarshipCase, updateScholarshipCase } from "@/actions/applications";
import { addDocumentItem, reviewDocument, setDocumentNeeded, startRecognition, updateRecognitionStep, uploadForStudent } from "@/actions/documents";
import { assignStaff, sendAccessLink, setAccountActive, setCaseStatus, unassignStaff, updateStudent } from "@/actions/people";
import {
  addArrivalItem, addStandardArrivalItems, createAppointment, createPreEnrolment, setSummaryStatus, updateAppointment, updateArrivalItem, updatePreEnrolment, uploadSummary,
} from "@/actions/visa";
import { createTask } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { TaskTable } from "@/components/portal/tasks";
import { Card, DataTable, Details, Empty, Expand, FileLink, Notice, Stat, Status, TextLink } from "@/components/portal/ui";
import { can, type AppSession } from "@/lib/auth/session";
import { fieldBuilder, options } from "@/lib/fields";
import { formatDate, formatDateTime, toDateTimeInput, type T } from "@/lib/portal";
import {
  getModules, listAcceptedWithoutPreEnrolment, listApplications, listAppointments, listArrivalItems, listAssignments, listCases, listDocuments,
  listIntakes, listPreEnrolments, listPrograms, listSummaries, listTasks, nameOf, staffOptions, type StaffName, type StudentDetail,
} from "@/lib/queries/staff";
import { APPOINTMENT_STATUSES, ARRIVAL_ITEMS, ARRIVAL_STATUSES, PRE_ENROLMENT_STATUSES, PRIORITIES, SCHOLARSHIP_STATUSES } from "@/lib/statuses";

interface TabProps {
  t: T;
  locale: string;
  db: ClientBase;
  session: AppSession;
  student: StudentDetail;
  staff: StaffName[];
}

const PDF = { accept: "application/pdf" };

export async function OverviewTab({ t, locale, db, session, student, staff }: TabProps) {
  const modules = (await getModules(db, student.id))!;
  const assignments = await listAssignments(db, student.id);
  const field = fieldBuilder(t, student);
  const assign = can(session, "students.assign");
  const responsibility = field("responsibility", "select", { required: true, options: options(t, "responsibilities", ["counselor", "document", "admission", "scholarship", "visa"]) });
  const person = field("staff_id", "select", { required: true, options: staffOptions(staff) });
  const orNone = (status: string | null) => (status ? <Status t={t} value={status} /> : "–");
  const isActive = student.case_status === "active";
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Stat label={t("tabs.documents")} href="?tab=documents" value={`${modules.documents_approved} / ${modules.documents_required}`} />
        <Stat label={t("tabs.applications")} href="?tab=applications" value={modules.applications} />
        <Stat label={t("tabs.scholarships")} href="?tab=scholarships" value={modules.scholarships} />
        <Stat label={t("modules.preEnrolment")} href="?tab=visa" value={orNone(modules.pre_enrolment)} />
        <Stat label={t("modules.appointments")} href="?tab=visa" value={orNone(modules.appointment)} />
        <Stat label={t("modules.summary")} href="?tab=visa" value={orNone(modules.summary)} />
        <Stat label={t("modules.arrival")} href="?tab=arrival" value={`${modules.arrival_done} / ${modules.arrival_total}`} />
      </div>
      <Card title={t("students.profile")}>
        <Details items={[
          [t("fields.email"), student.email], [t("fields.phone"), student.phone], [t("fields.preferred_language"), student.preferred_language === "am" ? "አማርኛ" : "English"],
          [t("fields.field_of_study"), student.field_of_study], [t("fields.intake"), student.intake], [t("fields.notes"), student.notes],
          ...(student.completed_at ? [[t("fields.completed_at"), formatDateTime(locale, student.completed_at)] as [string, string]] : []),
        ]} />
        <div className="grid gap-3 pt-6">
          {can(session, "students.update") && (
            <Expand label={t("common.edit")}>
              <ActionForm action={updateStudent} hidden={{ id: student.id }} submit={t("common.save")} fields={[
                field("full_name", "text", { required: true }), field("phone", "tel", { required: true }), field("field_of_study"), field("intake"), field("notes", "textarea"),
              ]} />
            </Expand>
          )}
          <div className="flex flex-wrap gap-3">
            {can(session, "students.complete") && (
              <ActionForm inline variant="secondary" action={setCaseStatus} hidden={{ id: student.id, case_status: isActive ? "completed" : "active" }}
                submit={t(isActive ? "students.complete" : "students.reopen")} confirm={t(isActive ? "students.completeConfirm" : "students.reopenConfirm")} />
            )}
            {student.is_active && can(session, "students.create", "students.update", "employees.manage") && (
              <ActionForm inline variant="secondary" action={sendAccessLink} hidden={{ id: student.profile_id, purpose: "password_reset" }} submit={t("employees.sendReset")} confirm={t("employees.sendConfirm")} />
            )}
            {student.is_active && can(session, "students.create", "employees.manage") && (
              <ActionForm inline variant="secondary" action={sendAccessLink} hidden={{ id: student.profile_id, purpose: "invite" }} submit={t("employees.sendInvite")} confirm={t("employees.sendConfirm")} />
            )}
            {can(session, "employees.manage") && (
              <ActionForm inline variant={student.is_active ? "danger" : "secondary"} action={setAccountActive} hidden={{ id: student.profile_id, active: student.is_active ? "no" : "yes" }}
                submit={t(student.is_active ? "employees.deactivate" : "employees.activate")} confirm={t(student.is_active ? "employees.deactivateConfirm" : "employees.activateConfirm")} />
            )}
          </div>
        </div>
      </Card>
      <Card title={t("students.team")}>
        <DataTable rows={assignments} empty={t("students.noTeam")} columns={[
          { label: t("fields.staff_id"), cell: (row) => nameOf(staff, row.staff_id) },
          { label: t("fields.responsibility"), cell: (row) => t(`responsibilities.${row.responsibility}`) },
          { label: t("fields.assigned_at"), cell: (row) => formatDateTime(locale, row.assigned_at) },
          { label: t("fields.unassigned_at"), cell: (row) => formatDateTime(locale, row.unassigned_at) },
          ...(assign ? [{
            label: t("common.actions"),
            cell: (row: (typeof assignments)[number]) => !row.unassigned_at && (
              <Expand label={t("common.edit")}>
                <div className="grid gap-4 text-left">
                  <ActionForm action={assignStaff} hidden={{ student_id: student.id, responsibility: row.responsibility, replaces: row.id }} submit={t("students.replace")} fields={[person]} />
                  <ActionForm action={unassignStaff} hidden={{ id: row.id }} submit={t("students.remove")} variant="danger" confirm={t("students.removeConfirm")} />
                </div>
              </Expand>
            ),
          }] : []),
        ]} />
        {assign && <div className="pt-4"><Expand label={t("students.assign")}><ActionForm action={assignStaff} hidden={{ student_id: student.id }} submit={t("students.assign")} fields={[person, responsibility]} resetOnSuccess /></Expand></div>}
      </Card>
    </div>
  );
}

export async function DocumentsTab({ t, locale, db, session, student }: TabProps) {
  const documents = await listDocuments(db, student.id);
  const field = fieldBuilder(t);
  const allow = {
    review: can(session, "documents.review"), upload: can(session, "documents.upload_for_student"),
    checklist: can(session, "checklist.manage"), recognition: can(session, "recognition.manage"),
  };
  return (
    <div className="grid gap-4">
      {documents.map((item) => {
        const current = item.versions.find((version) => version.id === item.current_version_id);
        const label = item.document_key ? t(`documentTypes.${item.document_key}`) : item.custom_label;
        return (
          <Card key={item.id}>
            <div className="flex items-start justify-between gap-4 pb-3">
              <div>
                <h2 className="title-1">{label}</h2>
                <p className="body-6 text-muted">{t(item.is_required ? "documents.required" : "common.optional")} · {t(item.allowed_format === "image" ? "documents.imageRule" : "documents.pdfRule")}</p>
              </div>
              <Status t={t} value={item.status} />
            </div>
            <div className="grid gap-3">
              {item.versions.length > 0 && (
                <ul className="grid gap-1">
                  {item.versions.map((version) => (
                    <li key={version.id} className="body-6">
                      {t("documents.version", { number: version.version_no })}:{" "}
                      {version.purged ? <span className="text-muted">{t("documents.purged")}</span> : <FileLink kind="document" id={version.id}>{version.original_filename}</FileLink>}
                      {" "}<span className="text-muted">
                        {formatDateTime(locale, version.uploaded_at)}{version.uploaded_on_behalf && ` · ${t("documents.byStaff")}`}
                        {version.decision && ` · ${t(`status.${version.decision}`)}`}{version.reason_key && `: ${t(`reasons.${version.reason_key}`)}`}{version.note && ` ${version.note}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {allow.review && item.status === "under_review" && current && (
                <div className="flex flex-wrap items-start gap-3">
                  <ActionForm inline action={reviewDocument} hidden={{ id: item.id, version_id: current.id, decision: "approved" }} submit={t("documents.approve")} confirm={t("documents.approveConfirm")} />
                  <div className="min-w-64 flex-1">
                    <Expand label={t("documents.reject")}>
                      <ActionForm action={reviewDocument} hidden={{ id: item.id, version_id: current.id, decision: "rejected" }} submit={t("documents.reject")} variant="danger" fields={[
                        field("reason_key", "select", { required: true, options: options(t, "reasons", ["blurry", "page_missing", "cut_off", "wrong_document", "expired", "not_readable", "other"]) }),
                        field("note", "textarea", { hint: t("documents.noteHint") }),
                      ]} />
                    </Expand>
                  </div>
                </div>
              )}
              {allow.upload && student.case_status === "active" && ["missing", "rejected"].includes(item.status) && (
                <Expand label={t("documents.uploadFor")}>
                  <ActionForm action={uploadForStudent} hidden={{ id: item.id }} submit={t("documents.upload")} resetOnSuccess
                    fields={[field("file", "file", { required: true, accept: item.allowed_format === "image" ? "image/jpeg,image/png" : "application/pdf" })]} />
                </Expand>
              )}
              {allow.checklist && ["missing", "not_required"].includes(item.status) && (
                <ActionForm inline variant="secondary" action={setDocumentNeeded} hidden={{ id: item.id, needed: item.status === "missing" ? "no" : "yes" }} submit={t(item.status === "missing" ? "documents.notNeeded" : "documents.needed")} />
              )}
              {item.steps.length > 0 ? (
                <Expand label={t("documents.recognition")} open>
                  <DataTable rows={item.steps} empty="" columns={[
                    { label: t("fields.step"), cell: (step) => t(`steps.${step.step_key}`) },
                    { label: t("fields.status"), cell: (step) => <Status t={t} value={step.status} /> },
                    { label: t("fields.reference"), cell: (step) => step.reference ?? "–" },
                    { label: t("fields.completed_on"), cell: (step) => formatDate(locale, step.completed_on) },
                    ...(allow.recognition ? [{
                      label: t("common.actions"),
                      cell: (step: (typeof item.steps)[number]) => {
                        const stepField = fieldBuilder(t, step);
                        return (
                          <Expand label={t("common.edit")}>
                            <ActionForm action={updateRecognitionStep} hidden={{ id: step.id }} submit={t("common.save")} fields={[
                              stepField("status", "select", { required: true, options: options(t, "status", ["pending", "in_progress", "done", "blocked", "not_needed"]) }),
                              stepField("reference"), stepField("completed_on", "date"), stepField("note", "textarea"),
                            ]} />
                          </Expand>
                        );
                      },
                    }] : []),
                  ]} />
                </Expand>
              ) : allow.recognition && item.needs_recognition && (
                <ActionForm inline variant="secondary" action={startRecognition} hidden={{ id: item.id }} submit={t("documents.startRecognition")} />
              )}
            </div>
          </Card>
        );
      })}
      {allow.checklist && (
        <Expand label={t("documents.addItem")}>
          <ActionForm action={addDocumentItem} hidden={{ student_id: student.id }} submit={t("common.add")} resetOnSuccess fields={[
            field("custom_label", "text", { required: true }),
            field("allowed_format", "select", { required: true, options: options(t, "formats", ["pdf", "image"]) }),
            field("is_required", "checkbox", { checked: ["on"] }),
          ]} />
        </Expand>
      )}
    </div>
  );
}

export async function ApplicationsTab({ t, locale, db, session, student, staff }: TabProps) {
  const rows = await listApplications(db, { studentId: student.id });
  const manage = can(session, "applications.manage");
  const intakes = manage ? await listIntakes(db, student.degree_level) : [];
  const field = fieldBuilder(t);
  return (
    <Card title={t("tabs.applications")}>
      <DataTable rows={rows} empty={t("applications.empty")} columns={[
        { label: t("fields.university"), cell: (row) => <TextLink href={`/${locale}/staff/applications/${row.id}`}>{row.university}</TextLink> },
        { label: t("fields.course"), cell: (row) => row.course },
        { label: t("fields.year"), cell: (row) => row.year },
        { label: t("fields.deadline"), cell: (row) => formatDate(locale, row.deadline) },
        { label: t("fields.assigned_officer"), cell: (row) => nameOf(staff, row.assigned_officer) },
        { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
      ]} />
      {manage && (
        <div className="pt-4">
          <Expand label={t("applications.new")}>
            {intakes.length === 0 ? <Empty>{t("applications.noIntakes")}</Empty> : (
              <ActionForm action={createApplication} hidden={{ student_id: student.id }} submit={t("applications.new")} fields={[
                field("course_intake_id", "select", { required: true, options: intakes.map((row) => ({ value: row.id, label: `${row.university}, ${row.course} (${row.year}, ${row.label})` })) }),
                field("assigned_officer", "select", { defaultValue: session.id, options: staffOptions(staff) }),
              ]} />
            )}
          </Expand>
        </div>
      )}
    </Card>
  );
}

export async function ScholarshipsTab({ t, locale, db, session, student, staff }: TabProps) {
  const rows = await listCases(db, student.id);
  const manage = can(session, "scholarships.manage");
  const programs = manage ? await listPrograms(db) : [];
  const create = fieldBuilder(t);
  return (
    <div className="grid gap-4">
      {rows.length === 0 && <Empty>{t("scholarships.noCases")}</Empty>}
      {rows.map((row) => {
        const field = fieldBuilder(t, row);
        return (
          <Card key={row.id} title={`${row.program} (${row.year})`}>
            <Details items={[
              [t("fields.authority"), row.authority], [t("fields.status"), <Status key="s" t={t} value={row.status} />], [t("fields.deadline"), formatDate(locale, row.deadline)],
              [t("fields.assigned_officer"), nameOf(staff, row.assigned_officer)], [t("fields.submitted_on"), formatDate(locale, row.submitted_on)],
              [t("fields.ranking_position"), row.ranking_position], [t("fields.result_notes"), row.result_notes], [t("fields.visible"), t(row.visible ? "common.yes" : "common.no")],
            ]} />
            {manage && (
              <div className="pt-4">
                <Expand label={t("common.edit")}>
                  <ActionForm action={updateScholarshipCase} hidden={{ id: row.id }} submit={t("common.save")} fields={[
                    field("status", "select", { required: true, options: options(t, "status", SCHOLARSHIP_STATUSES) }),
                    field("assigned_officer", "select", { options: staffOptions(staff) }), field("external_ref"), field("submitted_on", "date"),
                    field("ranking_position"), field("result_notes", "textarea", { hint: t("common.studentSees") }), field("appeal_notes", "textarea"), field("visible", "checkbox"),
                  ]} />
                </Expand>
              </div>
            )}
          </Card>
        );
      })}
      {manage && (
        <Expand label={t("scholarships.newCase")}>
          {programs.length === 0 ? <Empty>{t("scholarships.noPrograms")}</Empty> : (
            <ActionForm action={createScholarshipCase} hidden={{ student_id: student.id }} submit={t("scholarships.newCase")} resetOnSuccess fields={[
              create("program_id", "select", { required: true, options: programs.map((row) => ({ value: row.id, label: `${row.name} (${row.authority}, ${row.year})` })) }),
              create("assigned_officer", "select", { defaultValue: session.id, options: staffOptions(staff) }),
            ]} />
          )}
        </Expand>
      )}
    </div>
  );
}

export async function VisaTab({ t, locale, db, session, student }: TabProps) {
  const preEnrolments = await listPreEnrolments(db, student.id);
  const accepted = await listAcceptedWithoutPreEnrolment(db, student.id);
  const appointments = await listAppointments(db, student.id);
  const summaries = await listSummaries(db, student.id);
  const blank = fieldBuilder(t);
  const validated = preEnrolments.some((row) => ["validated", "completed"].includes(row.status));
  const manage = {
    pre: can(session, "preenrolment.manage"), appointment: can(session, "appointments.manage"),
    summary: can(session, "summaries.manage"), release: can(session, "summaries.release"),
  };
  return (
    <div className="grid gap-6">
      <Card title={t("modules.preEnrolment")}>
        <div className="grid gap-6">
          {preEnrolments.length === 0 && <Empty>{t("visa.noPreEnrolment")}</Empty>}
          {preEnrolments.map((row) => {
            const field = fieldBuilder(t, row);
            return (
              <div key={row.id} className="grid gap-4">
                <Details items={[
                  [t("fields.university"), row.university], [t("fields.course"), row.course], [t("fields.status"), <Status key="s" t={t} value={row.status} />],
                  [t("fields.universitaly_ref"), row.universitaly_ref], [t("fields.submitted_on"), formatDate(locale, row.submitted_on)],
                  [t("fields.validated_on"), formatDate(locale, row.validated_on)], [t("fields.visible"), t(row.visible ? "common.yes" : "common.no")],
                  [t("fields.file"), row.supporting_storage_path && <FileLink key="f" kind="pre_enrolment" id={row.id}>{t("documents.open")}</FileLink>],
                ]} />
                {manage.pre && (
                  <Expand label={t("common.edit")}>
                    <ActionForm action={updatePreEnrolment} hidden={{ id: row.id }} submit={t("common.save")} fields={[
                      field("status", "select", { required: true, options: options(t, "status", PRE_ENROLMENT_STATUSES) }), field("universitaly_ref"),
                      field("submitted_on", "date"), field("validated_on", "date"), field("additional_request", "textarea", { hint: t("common.studentSees") }),
                      field("student_note", "textarea", { hint: t("common.studentSees") }), field("file", "file", PDF), field("visible", "checkbox"),
                    ]} />
                  </Expand>
                )}
              </div>
            );
          })}
          {manage.pre && accepted.map((row) => (
            <ActionForm key={row.id} action={createPreEnrolment} hidden={{ application_id: row.id }} submit={t("visa.startPreEnrolment", { university: row.university })} variant="secondary" />
          ))}
        </div>
      </Card>
      <Card title={t("modules.appointments")}>
        <div className="grid gap-6">
          {!validated && <Notice>{t("visa.needsValidation")}</Notice>}
          {appointments.map((row) => {
            const field = fieldBuilder(t, row);
            return (
              <div key={row.id} className="grid gap-4">
                <Details items={[
                  [t("fields.status"), <Status key="s" t={t} value={row.status} />], [t("fields.appointment_at"), formatDateTime(locale, row.appointment_at)],
                  [t("fields.embassy"), row.embassy], [t("fields.location"), row.location], [t("fields.reference"), row.reference], [t("fields.released"), t(row.released ? "common.yes" : "common.no")],
                  [t("fields.file"), row.confirmation_path && <FileLink key="f" kind="appointment" id={row.id}>{t("visa.confirmation")}</FileLink>],
                ]} />
                {manage.appointment && (
                  <Expand label={t("common.edit")}>
                    <ActionForm action={updateAppointment} hidden={{ id: row.id }} submit={t("common.save")} fields={[
                      field("status", "select", { required: true, options: options(t, "status", APPOINTMENT_STATUSES) }),
                      field("appointment_at", "datetime-local", { defaultValue: toDateTimeInput(row.appointment_at), hint: t("visa.timeHint") }),
                      field("embassy"), field("location"), field("reference"), field("instructions", "textarea", { hint: t("common.studentSees") }),
                      field("file", "file", { ...PDF, label: t("visa.confirmation") }), field("released", "checkbox"),
                    ]} />
                  </Expand>
                )}
              </div>
            );
          })}
          {manage.appointment && <ActionForm action={createAppointment} hidden={{ student_id: student.id }} submit={t("visa.newAppointment")} variant="secondary" />}
        </div>
      </Card>
      <Card title={t("modules.summary")}>
        <DataTable rows={summaries} empty={t("visa.noSummary")} columns={[
          { label: t("fields.file"), cell: (row) => <FileLink kind="summary" id={row.id}>{`${t("documents.version", { number: row.version_no })}: ${row.original_filename}`}</FileLink> },
          { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
          { label: t("fields.notes"), cell: (row) => row.notes ?? "–" },
          {
            label: t("common.actions"),
            cell: (row) => (
              <span className="inline-flex flex-wrap gap-2">
                {manage.summary && row.status === "draft" && <ActionForm inline variant="secondary" action={setSummaryStatus} hidden={{ id: row.id, status: "ready" }} submit={t("visa.markReady")} />}
                {manage.release && row.status !== "released" && <ActionForm inline action={setSummaryStatus} hidden={{ id: row.id, status: "released" }} submit={t("visa.release")} confirm={t("visa.releaseConfirm")} />}
                {manage.release && row.status === "released" && <ActionForm inline variant="secondary" action={setSummaryStatus} hidden={{ id: row.id, status: "ready" }} submit={t("visa.withdraw")} confirm={t("visa.withdrawConfirm")} />}
              </span>
            ),
          },
        ]} />
        {manage.summary && (
          <div className="pt-4">
            <Expand label={t("visa.newSummary")}>
              <ActionForm action={uploadSummary} hidden={{ student_id: student.id }} submit={t("documents.upload")} resetOnSuccess fields={[blank("file", "file", { ...PDF, required: true }), blank("notes", "textarea")]} />
            </Expand>
          </div>
        )}
      </Card>
    </div>
  );
}

export async function ArrivalTab({ t, locale, db, session, student, staff }: TabProps) {
  const items = await listArrivalItems(db, student.id);
  const manage = can(session, "arrival_checklist.manage");
  const blank = fieldBuilder(t);
  return (
    <Card title={t("modules.arrival")}>
      <DataTable rows={items} empty={t("arrival.empty")} columns={[
        { label: t("fields.title"), cell: (row) => (row.item_key ? t(`arrivalItems.${row.item_key}`) : row.title) },
        { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
        { label: t("fields.owner_id"), cell: (row) => nameOf(staff, row.owner_id) },
        { label: t("fields.due_on"), cell: (row) => formatDate(locale, row.due_on) },
        { label: t("fields.visible"), cell: (row) => t(row.visible ? "common.yes" : "common.no") },
        ...(manage ? [{
          label: t("common.actions"),
          cell: (row: (typeof items)[number]) => {
            const field = fieldBuilder(t, row);
            return (
              <Expand label={t("common.edit")}>
                <ActionForm action={updateArrivalItem} hidden={{ id: row.id }} submit={t("common.save")} fields={[
                  field("status", "select", { required: true, options: options(t, "status", ARRIVAL_STATUSES) }), field("owner_id", "select", { options: staffOptions(staff) }),
                  field("due_on", "date"), field("instructions", "textarea", { hint: t("common.studentSees") }), field("completion_notes", "textarea"), field("visible", "checkbox"),
                ]} />
              </Expand>
            );
          },
        }] : []),
      ]} />
      {manage && (
        <div className="grid gap-4 pt-4">
          {ARRIVAL_ITEMS.some((key) => !items.some((item) => item.item_key === key)) && (
            <ActionForm variant="secondary" action={addStandardArrivalItems} hidden={{ student_id: student.id }} submit={t("arrival.addStandard")} />
          )}
          <Expand label={t("arrival.add")}>
            <ActionForm action={addArrivalItem} hidden={{ student_id: student.id }} submit={t("common.add")} resetOnSuccess fields={[
              blank("title", "text", { required: true }), blank("due_on", "date"), blank("instructions", "textarea", { hint: t("common.studentSees") }), blank("visible", "checkbox"),
            ]} />
          </Expand>
        </div>
      )}
    </Card>
  );
}

export async function TasksTab({ t, locale, db, session, student, staff }: TabProps) {
  const rows = await listTasks(db, { studentId: student.id, limit: 100 });
  const field = fieldBuilder(t);
  return (
    <Card title={t("nav.tasks")}>
      <TaskTable t={t} locale={locale} rows={rows} staff={staff} />
      {can(session, "tasks.manage") && (
        <div className="pt-4">
          <Expand label={t("tasks.new")}>
            <ActionForm action={createTask} hidden={{ student_id: student.id }} submit={t("tasks.new")} resetOnSuccess fields={[
              field("title", "text", { required: true }), field("assigned_to", "select", { defaultValue: session.id, options: staffOptions(staff) }),
              field("priority", "select", { required: true, defaultValue: "normal", options: options(t, "status", PRIORITIES) }), field("due_on", "date"), field("description", "textarea"),
            ]} />
          </Expand>
        </div>
      )}
    </Card>
  );
}
