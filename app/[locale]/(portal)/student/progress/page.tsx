import { Card, DataTable, Details, Empty, FileLink, Notice, PageHeader, Status } from "@/components/portal/ui";
import { asUser, requireStudent } from "@/lib/auth/session";
import { formatDate, formatDateTime, getT } from "@/lib/portal";
import { myAppointments, myArrivalItems, myPreEnrolments, myScholarships, mySummaries } from "@/lib/queries/student";

export default async function MyProgressPage({ params }: PageProps<"/[locale]/student/progress">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const data = await asUser(session, async (db) => ({
    scholarships: await myScholarships(db), preEnrolments: await myPreEnrolments(db), appointments: await myAppointments(db),
    summaries: await mySummaries(db), arrival: await myArrivalItems(db),
  }));
  const nothing = t("student.nothingYet");
  return (
    <>
      <PageHeader title={t("nav.progress")} />
      <div className="grid gap-6">
        <Card title={t("nav.scholarships")}>
          <DataTable rows={data.scholarships} empty={nothing} columns={[
            { label: t("fields.program"), cell: (row) => `${row.program_name} (${row.authority_name}, ${row.academic_year_label})` },
            { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
            { label: t("fields.submitted_on"), cell: (row) => formatDate(locale, row.submitted_on) },
            { label: t("fields.ranking_position"), cell: (row) => row.ranking_position ?? "–" },
            { label: t("fields.result_notes"), cell: (row) => row.result_notes ?? "–" },
          ]} />
        </Card>
        <Card title={t("modules.preEnrolment")}>
          {data.preEnrolments.length === 0 && <Empty>{nothing}</Empty>}
          {data.preEnrolments.map((row) => (
            <div key={row.id} className="grid gap-4">
              {row.additional_request && <Notice tone="bad">{row.additional_request}</Notice>}
              <Details items={[
                [t("fields.status"), <Status key="s" t={t} value={row.status} />], [t("fields.universitaly_ref"), row.universitaly_ref],
                [t("fields.submitted_on"), formatDate(locale, row.submitted_on)], [t("fields.validated_on"), formatDate(locale, row.validated_on)],
                [t("fields.student_note"), row.student_note],
              ]} />
              {row.supporting_storage_path && <FileLink kind="pre_enrolment" id={row.id}>{t("documents.open")}</FileLink>}
            </div>
          ))}
        </Card>
        <Card title={t("modules.appointments")}>
          {data.appointments.length === 0 && <Empty>{nothing}</Empty>}
          {data.appointments.map((row) => (
            <div key={row.id} className="grid gap-4">
              <Details items={[
                [t("fields.status"), <Status key="s" t={t} value={row.status} />], [t("fields.appointment_at"), formatDateTime(locale, row.appointment_at)],
                [t("fields.embassy"), row.embassy], [t("fields.location"), row.location], [t("fields.reference"), row.reference], [t("fields.instructions"), row.instructions],
              ]} />
              {row.confirmation_path && <FileLink kind="appointment" id={row.id}>{t("visa.confirmation")}</FileLink>}
            </div>
          ))}
        </Card>
        <Card title={t("modules.summary")}>
          <DataTable rows={data.summaries} empty={nothing} columns={[
            { label: t("fields.file"), cell: (row) => <FileLink kind="summary" id={row.id}>{t("documents.version", { number: row.version_no })}</FileLink> },
            { label: t("fields.date"), cell: (row) => formatDateTime(locale, row.released_at) },
          ]} />
        </Card>
        <Card title={t("modules.arrival")}>
          <DataTable rows={data.arrival} empty={nothing} columns={[
            { label: t("fields.title"), cell: (row) => (row.item_key ? t(`arrivalItems.${row.item_key}`) : row.title) },
            { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
            { label: t("fields.due_on"), cell: (row) => formatDate(locale, row.due_on) },
            { label: t("fields.instructions"), cell: (row) => row.instructions ?? "–" },
          ]} />
        </Card>
      </div>
    </>
  );
}
