import { redirect } from "next/navigation";
import { getSession, homePath } from "@/lib/auth/session";

/** Where login lands: sends each person to their own portal. */
export default async function AccountPage({ params }: PageProps<"/[locale]/account">) {
  const { locale } = await params;
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  redirect(session.mfa === "ok" ? homePath(locale, session.kind) : `/${locale}/mfa`);
}
