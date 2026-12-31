import { Shell } from "@/components/portal/shell";
import { routableLocales } from "@/i18n/config";
import { asUser, requireStudent } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { unreadCount } from "@/lib/queries/shared";

const LANGUAGES = { en: "English", am: "አማርኛ" };

export default async function StudentLayout({ children, params }: LayoutProps<"/[locale]/student">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const unread = await asUser(session, (db) => unreadCount(db, session));
  const items = ([["dashboard", ""], ["documents", "/documents"], ["applications", "/applications"], ["progress", "/progress"], ["notifications", "/notifications"]] as const)
    .map(([key, path]) => ({ href: `/${locale}/student${path}`, label: t(`nav.${key}`), count: key === "notifications" ? unread : undefined }));
  return (
    <Shell title={t("portals.student")} person={session.full_name} items={items} languages={routableLocales.map((code) => ({ code, label: LANGUAGES[code] }))}>
      {children}
    </Shell>
  );
}
