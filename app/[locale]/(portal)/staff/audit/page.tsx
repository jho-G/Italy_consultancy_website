import { Filter } from "@/components/portal/filter";
import { Card, DataTable, PageHeader, Pagination } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { formatDateTime, getT, isUuid, readSearch } from "@/lib/portal";
import { listAudit } from "@/lib/queries/admin";
import { nameOf, staffDirectory } from "@/lib/queries/staff";

export default async function AuditPage({ params, searchParams }: PageProps<"/[locale]/staff/audit">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "audit.view");
  const { get, page, offset } = await readSearch(searchParams);
  const filter = { action: get("action"), table: get("table"), actor: get("actor") };
  const { rows, staff } = await asUser(session, async (db) => ({
    rows: await listAudit(db, { ...filter, actor: isUuid(filter.actor) ? filter.actor : undefined, offset }), staff: await staffDirectory(db),
  }));
  const query = Object.fromEntries(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return (
    <>
      <PageHeader title={t("nav.audit")} description={t("audit.intro")} />
      <Card>
        <Filter t={t} fields={[
          { name: "action", label: t("audit.action"), value: filter.action }, { name: "table", label: t("audit.record"), value: filter.table },
          { name: "actor", label: t("audit.actor"), value: filter.actor, options: staff.map(({ id, full_name }) => ({ value: id, label: full_name })) },
        ]} />
        <DataTable rows={rows} empty={t("common.empty")} columns={[
          { label: t("fields.date"), cell: (row) => formatDateTime(locale, row.created_at) },
          { label: t("audit.actor"), cell: (row) => nameOf(staff, row.actor_id) },
          { label: t("audit.action"), cell: (row) => row.action },
          { label: t("audit.record"), cell: (row) => row.table_name ?? "–" },
          {
            label: t("audit.details"),
            cell: (row) => (
              <details>
                <summary className="cursor-pointer py-2 text-brand">{t("audit.details")}</summary>
                <pre className="max-w-xl overflow-x-auto text-left text-xs whitespace-pre-wrap">{JSON.stringify({ id: row.record_id, ...row.changes, ...row.metadata }, null, 2)}</pre>
              </details>
            ),
          },
        ]} />
        <Pagination t={t} page={page} total={rows[0]?.total ?? 0} href={(next) => `?${new URLSearchParams({ ...query, page: String(next) })}`} />
      </Card>
    </>
  );
}
