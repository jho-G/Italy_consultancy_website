import { Shell, type NavItem } from "@/components/portal/shell";
import { routableLocales } from "@/i18n/config";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { unreadCount } from "@/lib/queries/shared";

const LANGUAGES = { en: "English", am: "አማርኛ" };

export default async function StaffLayout({ children, params }: LayoutProps<"/[locale]/staff">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  const unread = await asUser(session, (db) => unreadCount(db, session));
  const isAdmin = session.roles.some((role) => ["super_admin", "director", "ops_manager"].includes(role));
  const item = (key: string, path: string, allowed = true, count?: number): NavItem[] =>
    allowed ? [{ href: `/${locale}/staff${path}`, label: t(`nav.${key}`), count }] : [];
  const items = [
    ...item("dashboard", ""),
    ...item("students", "/students", can(session, "students.view_all", "students.view_assigned")),
    ...item("applications", "/applications", can(session, "applications.manage", "applications.visibility", "students.view_all")),
    ...item("tasks", "/tasks"),
    ...item("directory", "/directory"),
    ...item("scholarships", "/scholarships"),
    ...item("notifications", "/notifications", true, unread),
    ...item("employees", "/employees", can(session, "employees.manage")),
    ...item("roles", "/roles", can(session, "roles.manage")),
    ...item("reports", "/reports", can(session, "reports.view")),
    ...item("audit", "/audit", can(session, "audit.view")),
    ...item("settings", "/settings", can(session, "settings.manage")),
  ];
  return (
    <Shell
      title={t(isAdmin ? "portals.admin" : "portals.employee")} person={session.full_name} items={items}
      languages={routableLocales.map((code) => ({ code, label: LANGUAGES[code] }))}
    >
      {children}
    </Shell>
  );
}
