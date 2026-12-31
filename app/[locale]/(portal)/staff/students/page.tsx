import Link from "next/link";
import { Filter } from "@/components/portal/filter";
import { Card, DataTable, PageHeader, Pagination, Status, TextLink } from "@/components/portal/ui";
import { buttonStyle } from "@/components/ui/button";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { options } from "@/lib/fields";
import { getT, readSearch } from "@/lib/portal";
import { listStudents } from "@/lib/queries/staff";

export default async function StudentsPage({ params, searchParams }: PageProps<"/[locale]/staff/students">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "students.view_all", "students.view_assigned");
  const { get, page, offset } = await readSearch(searchParams);
  const filter = { q: get("q"), status: get("status"), degree: get("degree") };
  const rows = await asUser(session, (db) => listStudents(db, { ...filter, offset }));
  const query = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return (
    <>
      <PageHeader title={t("nav.students")}>
        {can(session, "students.create") && <Link href={`/${locale}/staff/students/new`} className={buttonStyle()}>{t("students.new")}</Link>}
      </PageHeader>
      <Card>
        <Filter t={t} fields={[
          { name: "q", label: t("common.search"), value: filter.q },
          { name: "status", label: t("fields.case_status"), value: filter.status, options: options(t, "status", ["active", "completed", "deactivated"]) },
          { name: "degree", label: t("fields.degree_level"), value: filter.degree, options: options(t, "degrees", ["bachelor", "master"]) },
        ]} />
        <DataTable rows={rows} empty={t("students.empty")} columns={[
          { label: t("fields.student"), cell: (row) => <TextLink href={`/${locale}/staff/students/${row.id}`}>{row.full_name}</TextLink> },
          { label: t("fields.student_number"), cell: (row) => row.student_number },
          { label: t("fields.degree_level"), cell: (row) => t(`degrees.${row.degree_level}`) },
          { label: t("fields.intake"), cell: (row) => row.intake ?? "–" },
          { label: t("dashboard.reviews"), cell: (row) => row.waiting_reviews },
          { label: t("fields.case_status"), cell: (row) => <Status t={t} value={row.case_status} /> },
        ]} />
        <Pagination t={t} page={page} total={rows[0]?.total ?? 0} href={(next) => `?${new URLSearchParams([...query, ["page", String(next)]])}`} />
      </Card>
    </>
  );
}
