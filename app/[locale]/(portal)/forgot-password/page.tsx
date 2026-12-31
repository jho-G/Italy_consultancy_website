import { requestReset } from "@/actions/auth";
import { ActionForm } from "@/components/portal/action-form";
import { AuthCard } from "@/components/portal/auth-card";
import { TextLink } from "@/components/portal/ui";
import { getT } from "@/lib/portal";

export default async function ForgotPasswordPage({ params }: PageProps<"/[locale]/forgot-password">) {
  const { locale } = await params;
  const t = await getT(locale);
  return (
    <AuthCard locale={locale} title={t("auth.forgot")} body={t("auth.forgotBody")}>
      <ActionForm action={requestReset} submit={t("auth.sendLink")} fields={[{ name: "email", label: t("fields.email"), type: "email", required: true, autoComplete: "username" }]} />
      <p className="pt-4"><TextLink href={`/${locale}/login`}>{t("auth.backToLogin")}</TextLink></p>
    </AuthCard>
  );
}
