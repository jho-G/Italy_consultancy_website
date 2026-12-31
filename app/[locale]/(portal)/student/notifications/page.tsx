import { markMyNotificationsRead } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { NotificationList } from "@/components/portal/notifications";
import { Card, PageHeader } from "@/components/portal/ui";
import { asUser, requireStudent } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { listNotifications } from "@/lib/queries/shared";

export default async function StudentNotificationsPage({ params }: PageProps<"/[locale]/student/notifications">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const rows = await asUser(session, (db) => listNotifications(db, session));
  return (
    <>
      <PageHeader title={t("nav.notifications")}>
        {rows.some((row) => !row.read_at) && <ActionForm inline variant="secondary" action={markMyNotificationsRead} submit={t("notifications.markRead")} />}
      </PageHeader>
      <Card><NotificationList t={t} locale={locale} kind="student" rows={rows} /></Card>
    </>
  );
}
