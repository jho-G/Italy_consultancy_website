import { Card, Details, Empty, FileLink, Notice, PageHeader, Status } from "@/components/portal/ui";
import { asUser, requireStudent } from "@/lib/auth/session";
import { formatDate, getT } from "@/lib/portal";
import { myApplications } from "@/lib/queries/student";

export default async function MyApplicationsPage({ params }: PageProps<"/[locale]/student/applications">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const { applications, inPreparation } = await asUser(session, myApplications);
  return (
    <>
      <PageHeader title={t("nav.applications")} />
      {inPreparation > 0 && <Notice>{t("applications.inPreparation", { count: inPreparation })}</Notice>}
      <div className="grid gap-4">
        {applications.length === 0 && inPreparation === 0 && <Empty>{t("applications.empty")}</Empty>}
        {applications.map((item) => (
          <Card key={item.id}>
            <div className="flex items-start justify-between gap-4 pb-4">
              <h2 className="heading-6">{item.university_name ?? t("applications.universityHidden")}</h2>
              <Status t={t} value={item.visible_status} />
            </div>
            <Details items={[
              [t("fields.course"), item.course_name ?? t("applications.courseHidden")],
              [t("fields.year"), item.academic_year_label],
              [t("fields.submitted_on"), formatDate(locale, item.submitted_on)],
              [t("fields.decision_on"), formatDate(locale, item.decision_on)],
              ...(item.external_ref ? [[t("fields.external_ref"), item.external_ref] as [string, string]] : []),
            ]} />
            {item.files.length > 0 && (
              <ul className="pt-4">{item.files.map((file) => <li key={file.id}><FileLink kind="letter" id={file.id}>{t(`letters.${file.file_kind}`)}</FileLink></li>)}</ul>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
