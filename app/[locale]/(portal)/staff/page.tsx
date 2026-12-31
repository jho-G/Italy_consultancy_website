import { ReportCards } from "@/components/portal/report-cards";
import { TaskTable } from "@/components/portal/tasks";
import { Card, DataTable, Notice, PageHeader, Stat, TextLink } from "@/components/portal/ui";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { formatDateTime, getT, readSearch } from "@/lib/portal";
import { getReport, getStorageUse, listBackups } from "@/lib/queries/admin";
import { getDashboard, listTasks, listWaitingReviews } from "@/lib/queries/staff";

export default async function StaffDashboard({ params, searchParams }: PageProps<"/[locale]/staff">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  const { get } = await readSearch(searchParams);
  const canSeeHealth = can(session, "settings.manage");
  const data = await asUser(session, async (db) => ({
    counts: await getDashboard(db),
    reviews: await listWaitingReviews(db),
    tasks: await listTasks(db, { mine: true, open: true, limit: 10 }),
    backup: canSeeHealth ? (await listBackups(db))[0] : undefined,
    report: can(session, "reports.view") ? await getReport(db) : [],
    storage: canSeeHealth ? await getStorageUse(db) : null,
  }));
  const { counts } = data;
  const base = `/${locale}/staff`;
  return (
    <>
      {get("denied") && <Notice tone="bad">{t("errors.forbidden")}</Notice>}
      <PageHeader title={t("nav.dashboard")} description={t("student.welcome", { name: session.full_name })} />
      <div className="grid gap-6">
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Stat label={t("dashboard.active")} value={counts.active} href={`${base}/students?status=active`} />
          <Stat label={t("dashboard.completed")} value={counts.completed} href={`${base}/students?status=completed`} />
          <Stat label={t("dashboard.reviews")} value={counts.reviews} />
          <Stat label={t("dashboard.deadlines")} value={counts.deadlines} />
          <Stat label={t("dashboard.pending")} value={counts.pending_applications} />
          <Stat label={t("dashboard.accepted")} value={counts.accepted} />
          <Stat label={t("dashboard.rejected")} value={counts.rejected} />
          <Stat label={t("dashboard.overdue")} value={`${counts.overdue_tasks} / ${counts.open_tasks}`} href={`${base}/tasks`} />
        </div>
        {can(session, "tasks.manage") && counts.unassigned_tasks > 0 && (
          <Notice tone="bad">{t("dashboard.unassigned", { count: counts.unassigned_tasks })} <TextLink href={`${base}/tasks`}>{t("nav.tasks")}</TextLink></Notice>
        )}
        <Card title={t("dashboard.reviews")}>
          <DataTable rows={data.reviews} empty={t("dashboard.noReviews")} columns={[
            { label: t("fields.student"), cell: (row) => <TextLink href={`${base}/students/${row.student_id}?tab=documents`}>{row.full_name}</TextLink> },
            { label: t("fields.document"), cell: (row) => (row.document_key ? t(`documentTypes.${row.document_key}`) : row.custom_label) },
            { label: t("fields.uploaded_at"), cell: (row) => formatDateTime(locale, row.uploaded_at) },
          ]} />
        </Card>
        <Card title={t("dashboard.myTasks")}><TaskTable t={t} locale={locale} rows={data.tasks} staff={[]} /></Card>
        {data.report.length > 0 && <div className="grid gap-6 lg:grid-cols-2"><ReportCards t={t} report={data.report} /></div>}
        {canSeeHealth && data.storage && (
          <Card title={t("dashboard.health")}>
            <p>{t("dashboard.storage", { files: data.storage.files, megabytes: data.storage.megabytes })}</p>
            <p>{data.backup ? `${t(`backups.${data.backup.backup_type}`)}: ${t(`status.${data.backup.status}`)}, ${formatDateTime(locale, data.backup.started_at)}` : t("backups.none")}</p>
          </Card>
        )}
      </div>
    </>
  );
}
