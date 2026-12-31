import { purgeOldVersions, recordBackup, runJobsNow } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { Card, DataTable, Expand, PageHeader, Status } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, options } from "@/lib/fields";
import { formatDateTime, getT } from "@/lib/portal";
import { getStorageUse, listBackups, listPurgeableVersions } from "@/lib/queries/admin";

export default async function SettingsPage({ params }: PageProps<"/[locale]/staff/settings">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "settings.manage");
  const { backups, storage, purgeable } = await asUser(session, async (db) => ({
    backups: await listBackups(db), storage: (await getStorageUse(db))!, purgeable: (await listPurgeableVersions(db)).length,
  }));
  const field = fieldBuilder(t);
  return (
    <>
      <PageHeader title={t("nav.settings")} />
      <div className="grid gap-6">
        <Card title={t("backups.title")}>
          <DataTable rows={backups} empty={t("backups.none")} columns={[
            { label: t("fields.backup_type"), cell: (row) => t(`backups.${row.backup_type}`) }, { label: t("fields.status"), cell: (row) => <Status t={t} value={row.status} /> },
            { label: t("fields.date"), cell: (row) => formatDateTime(locale, row.started_at) }, { label: t("fields.location"), cell: (row) => row.location ?? "–" },
          ]} />
          <div className="pt-4">
            <Expand label={t("backups.record")}>
              <ActionForm action={recordBackup} submit={t("backups.record")} resetOnSuccess fields={[
                field("backup_type", "select", { required: true, options: options(t, "backups", ["database", "storage", "full", "restore_drill"]) }),
                field("status", "select", { required: true, options: options(t, "status", ["succeeded", "failed"]) }), field("location"), field("notes", "textarea"),
              ]} />
            </Expand>
          </div>
        </Card>
        <Card title={t("settings.storage")}>
          <p className="pb-4">{t("dashboard.storage", { files: storage.files, megabytes: storage.megabytes })}</p>
          <p className="pb-4 text-muted">{t("settings.purgeBody", { count: purgeable })}</p>
          {purgeable > 0 && <ActionForm action={purgeOldVersions} submit={t("settings.purge")} variant="danger" confirm={t("settings.purgeConfirm", { count: purgeable })} />}
        </Card>
        <Card title={t("settings.jobs")}>
          <p className="pb-4 text-muted">{t("settings.jobsBody")}</p>
          <ActionForm action={runJobsNow} submit={t("settings.runJobs")} variant="secondary" />
        </Card>
      </div>
    </>
  );
}
