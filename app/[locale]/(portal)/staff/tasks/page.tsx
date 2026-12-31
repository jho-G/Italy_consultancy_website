import { createTask } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { Filter } from "@/components/portal/filter";
import { TaskTable } from "@/components/portal/tasks";
import { Card, Expand, PageHeader, Pagination } from "@/components/portal/ui";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, options } from "@/lib/fields";
import { getT, readSearch } from "@/lib/portal";
import { listTasks, staffDirectory, staffOptions } from "@/lib/queries/staff";
import { PRIORITIES } from "@/lib/statuses";

export default async function TasksPage({ params, searchParams }: PageProps<"/[locale]/staff/tasks">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  const { get, page, offset } = await readSearch(searchParams);
  const show = get("show");
  const { rows, staff } = await asUser(session, async (db) => ({
    rows: await listTasks(db, { mine: show === "mine", open: show !== "closed_too", offset }), staff: await staffDirectory(db),
  }));
  const field = fieldBuilder(t);
  return (
    <>
      <PageHeader title={t("nav.tasks")} />
      <Card>
        <Filter t={t} fields={[{ name: "show", label: t("tasks.show"), value: show, options: options(t, "tasks", ["mine", "closed_too"]) }]} />
        <TaskTable t={t} locale={locale} rows={rows} staff={staff} />
        <Pagination t={t} page={page} total={rows[0]?.total ?? 0} href={(next) => `?${new URLSearchParams({ ...(show && { show }), page: String(next) })}`} />
        {can(session, "tasks.manage") && (
          <div className="pt-4">
            <Expand label={t("tasks.new")}>
              <ActionForm action={createTask} submit={t("tasks.new")} resetOnSuccess fields={[
                field("title", "text", { required: true }), field("assigned_to", "select", { defaultValue: session.id, options: staffOptions(staff) }),
                field("priority", "select", { required: true, defaultValue: "normal", options: options(t, "status", PRIORITIES) }), field("due_on", "date"), field("description", "textarea"),
              ]} />
            </Expand>
          </div>
        )}
      </Card>
    </>
  );
}
