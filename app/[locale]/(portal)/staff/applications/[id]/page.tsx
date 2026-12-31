import { notFound } from "next/navigation";
import { setVisibility, updateApplication, uploadLetter } from "@/actions/applications";
import { ActionForm } from "@/components/portal/action-form";
import { Card, DataTable, Details, Expand, FileLink, PageHeader, Status, TextLink } from "@/components/portal/ui";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, options } from "@/lib/fields";
import { formatDate, formatDateTime, getT, isUuid } from "@/lib/portal";
import { getApplication, nameOf, staffDirectory, staffOptions } from "@/lib/queries/staff";
import { APPLICATION_STATUSES, LETTER_KINDS } from "@/lib/statuses";

export default async function ApplicationPage({ params }: PageProps<"/[locale]/staff/applications/[id]">) {
  const { locale, id } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  if (!isUuid(id)) notFound();
  const data = await asUser(session, async (db) => ({ found: await getApplication(db, id), staff: await staffDirectory(db) }));
  if (!data.found) notFound();
  const { staff, found: { application, visibility, history, files } } = data;
  const field = fieldBuilder(t, application);
  const show = fieldBuilder(t, visibility);
  return (
    <>
      <PageHeader title={application.university} description={`${application.course} · ${application.year}`}><Status t={t} value={application.status} /></PageHeader>
      <p className="pb-4"><TextLink href={`/${locale}/staff/students/${application.student_id}?tab=applications`}>{`${application.student_name} (${application.student_number})`}</TextLink></p>
      <div className="grid gap-6">
        <Card title={t("applications.details")}>
          <Details items={[
            [t("fields.intake"), application.intake], [t("fields.deadline"), formatDate(locale, application.deadline)], [t("fields.assigned_officer"), nameOf(staff, application.assigned_officer)],
            [t("fields.internal_ref"), application.internal_ref], [t("fields.external_ref"), application.external_ref], [t("fields.submitted_on"), formatDate(locale, application.submitted_on)],
            [t("fields.eligibility_letter_on"), formatDate(locale, application.eligibility_letter_on)], [t("fields.decision_on"), formatDate(locale, application.decision_on)], [t("fields.notes"), application.notes],
          ]} />
          {can(session, "applications.manage") && (
            <div className="pt-4">
              <Expand label={t("common.edit")}>
                <ActionForm action={updateApplication} hidden={{ id }} submit={t("common.save")} fields={[
                  field("status", "select", { required: true, options: options(t, "status", APPLICATION_STATUSES) }), field("assigned_officer", "select", { options: staffOptions(staff) }),
                  field("internal_ref"), field("external_ref"), field("submitted_on", "date"), field("decision_on", "date"), field("eligibility_letter_on", "date"), field("notes", "textarea"),
                ]} />
              </Expand>
            </div>
          )}
        </Card>
        <Card title={t("applications.visibility")}>
          {can(session, "applications.visibility") ? (
            <ActionForm action={setVisibility} hidden={{ id }} submit={t("common.save")} confirm={t("applications.visibilityConfirm")} fields={[
              show("visibility_mode", "select", { required: true, options: options(t, "visibility", ["auto", "released", "hidden"]) }),
              show("hide_university", "checkbox"), show("hide_course", "checkbox"), show("hide_reference", "checkbox"),
              show("release_result", "checkbox"), show("release_letters", "checkbox", { hint: t("applications.lettersHint") }),
            ]} />
          ) : (
            <Details items={[
              [t("fields.visibility_mode"), t(`visibility.${visibility.visibility_mode}`)],
              ...(["hide_university", "hide_course", "hide_reference", "release_result", "release_letters"] as const).map((key) => [t(`fields.${key}`), t(visibility[key] ? "common.yes" : "common.no")] as [string, string]),
            ]} />
          )}
        </Card>
        <Card title={t("applications.letters")}>
          <DataTable rows={files} empty={t("applications.noLetters")} columns={[
            { label: t("fields.file_kind"), cell: (row) => t(`letters.${row.file_kind}`) },
            { label: t("fields.file"), cell: (row) => <FileLink kind="letter" id={row.id}>{row.original_filename}</FileLink> },
            { label: t("fields.uploaded_at"), cell: (row) => formatDateTime(locale, row.uploaded_at) },
          ]} />
          {can(session, "applications.manage") && (
            <div className="pt-4">
              <Expand label={t("applications.addLetter")}>
                <ActionForm action={uploadLetter} hidden={{ id }} submit={t("documents.upload")} resetOnSuccess fields={[
                  field("file_kind", "select", { required: true, options: options(t, "letters", LETTER_KINDS) }), field("file", "file", { required: true, accept: "application/pdf" }),
                ]} />
              </Expand>
            </div>
          )}
        </Card>
        <Card title={t("applications.history")}>
          <DataTable rows={history} empty="–" columns={[
            { label: t("fields.date"), cell: (row) => formatDateTime(locale, row.changed_at) },
            { label: t("fields.status"), cell: (row) => <Status t={t} value={row.to_status} /> },
            { label: t("fields.changed_by"), cell: (row) => nameOf(staff, row.changed_by) },
          ]} />
        </Card>
      </div>
    </>
  );
}
