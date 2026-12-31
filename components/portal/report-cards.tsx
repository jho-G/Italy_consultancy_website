import { Card, DataTable, Status } from "@/components/portal/ui";
import type { T } from "@/lib/portal";
import type { getReport } from "@/lib/queries/admin";

/** How many records are in each status, one card per module. */
export function ReportCards({ t, report }: { t: T; report: Awaited<ReturnType<typeof getReport>> }) {
  return [...new Set(report.map((row) => row.module))].map((module) => (
    <Card key={module} title={t(`reports.${module}`)}>
      <DataTable rows={report.filter((row) => row.module === module)} empty="–" columns={[
        { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> }, { label: t("reports.count"), cell: (row) => row.count },
      ]} />
    </Card>
  ));
}
