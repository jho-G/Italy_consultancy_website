import { redirect } from "next/navigation";
import { AuthCard } from "@/components/portal/auth-card";
import { LoginForm } from "@/components/portal/login-form";
import { TextLink } from "@/components/portal/ui";
import { isGoogleEnabled } from "@/lib/auth/options";
import { getSession } from "@/lib/auth/session";
import { getT, readSearch } from "@/lib/portal";

export default async function LoginPage({ params, searchParams }: PageProps<"/[locale]/login">) {
  const { locale } = await params;
  const t = await getT(locale);
  if (await getSession()) redirect(`/${locale}/account`);
  const { get } = await readSearch(searchParams);
  return (
    <AuthCard locale={locale} title={t("auth.loginTitle")} body={t("auth.loginBody")}>
      <LoginForm google={isGoogleEnabled()} failed={Boolean(get("error"))} />
      <p className="pt-4"><TextLink href={`/${locale}/forgot-password`}>{t("auth.forgot")}</TextLink></p>
    </AuthCard>
  );
}
