import { Filter } from "@/components/portal/filter";
import { Card, DataTable, PageHeader, Pagination, Status, TextLink } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { options } from "@/lib/fields";
import { formatDate, getT, readSearch } from "@/lib/portal";
import { listApplications } from "@/lib/queries/staff";
import { APPLICATION_STATUSES } from "@/lib/statuses";

export default async function ApplicationsPage({ params, searchParams }: PageProps<"/[locale]/staff/applications">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "applications.manage", "applications.visibility", "students.view_all");
  const { get, page, offset } = await readSearch(searchParams);
  const status = get("status");
  const rows = await asUser(session, (db) => listApplications(db, { status, offset }));
  return (
    <>
      <PageHeader title={t("nav.applications")} description={t("applications.intro")} />
      <Card>
        <Filter t={t} fields={[{ name: "status", label: t("fields.status"), value: status, options: options(t, "status", APPLICATION_STATUSES) }]} />
        <DataTable rows={rows} empty={t("applications.empty")} columns={[
          { label: t("fields.student"), cell: (row) => <TextLink href={`/${locale}/staff/students/${row.student_id}?tab=applications`}>{row.student_name}</TextLink> },
          { label: t("fields.university"), cell: (row) => <TextLink href={`/${locale}/staff/applications/${row.id}`}>{`${row.university}, ${row.course}`}</TextLink> },
          { label: t("fields.year"), cell: (row) => row.year },
          { label: t("fields.deadline"), cell: (row) => formatDate(locale, row.deadline) },
          { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
        ]} />
        <Pagination t={t} page={page} total={rows[0]?.total ?? 0} href={(next) => `?${new URLSearchParams({ ...(status && { status }), page: String(next) })}`} />
      </Card>
    </>
  );
}
