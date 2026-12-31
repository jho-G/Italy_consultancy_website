import Link from "next/link";
import { Card, DataTable, PageHeader, Pagination, Status, TextLink } from "@/components/portal/ui";
import { buttonStyle } from "@/components/ui/button";
import { asUser, requireStaff } from "@/lib/auth/session";
import { getT, readSearch } from "@/lib/portal";
import { listEmployees } from "@/lib/queries/admin";

export default async function EmployeesPage({ params, searchParams }: PageProps<"/[locale]/staff/employees">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "employees.manage");
  const { page, offset } = await readSearch(searchParams);
  const rows = await asUser(session, (db) => listEmployees(db, offset));
  return (
    <>
      <PageHeader title={t("nav.employees")}><Link href={`/${locale}/staff/employees/new`} className={buttonStyle()}>{t("employees.new")}</Link></PageHeader>
      <Card>
        <DataTable rows={rows} empty={t("common.empty")} columns={[
          { label: t("fields.full_name"), cell: (row) => <TextLink href={`/${locale}/staff/employees/${row.id}`}>{row.full_name}</TextLink> },
          { label: t("fields.email"), cell: (row) => row.email },
          { label: t("fields.roles"), cell: (row) => row.role_keys.map((key) => t(`roles.${key}`)).join(", ") || "–" },
          { label: t("fields.status"), cell: (row) => <Status t={t} value={row.is_active ? "active" : "deactivated"} /> },
        ]} />
        <Pagination t={t} page={page} total={rows[0]?.total ?? 0} href={(next) => `?page=${next}`} />
      </Card>
    </>
  );
}
