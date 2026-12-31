import { ReportCards } from "@/components/portal/report-cards";
import { Card, DataTable, PageHeader } from "@/components/portal/ui";
import { buttonStyle } from "@/components/ui/button";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { exportNames, getReport, getWorkload } from "@/lib/queries/admin";

export default async function ReportsPage({ params }: PageProps<"/[locale]/staff/reports">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "reports.view");
  const { report, workload } = await asUser(session, async (db) => ({ report: await getReport(db), workload: await getWorkload(db) }));
  return (
    <>
      <PageHeader title={t("nav.reports")}>
        {can(session, "exports.run") && exportNames.map((name) => (
          <a key={name} href={`/api/exports/${name}`} className={buttonStyle({ variant: "secondary" })}>{t("reports.export", { name: t(`reports.${name}`) })}</a>
        ))}
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-2">
        <ReportCards t={t} report={report} />
        <Card title={t("reports.workload")}>
          <DataTable rows={workload} empty={t("common.empty")} columns={[
            { label: t("fields.staff_id"), cell: (row) => row.full_name }, { label: t("nav.students"), cell: (row) => row.students }, { label: t("nav.tasks"), cell: (row) => row.tasks },
          ]} />
        </Card>
      </div>
    </>
  );
}
