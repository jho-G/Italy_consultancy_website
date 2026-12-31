import { setPassword } from "@/actions/auth";
import { ActionForm } from "@/components/portal/action-form";
import { AuthCard } from "@/components/portal/auth-card";
import { TextLink } from "@/components/portal/ui";
import { isTokenValid } from "@/lib/auth/accounts";
import { getT, readSearch } from "@/lib/portal";

export default async function SetPasswordPage({ params, searchParams }: PageProps<"/[locale]/set-password">) {
  const { locale } = await params;
  const t = await getT(locale);
  const token = (await readSearch(searchParams)).get("token");
  if (!token || !(await isTokenValid(token))) {
    return (
      <AuthCard locale={locale} title={t("auth.linkInvalid")} body={t("auth.linkInvalidBody")}>
        <TextLink href={`/${locale}/forgot-password`}>{t("auth.sendLink")}</TextLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard locale={locale} title={t("auth.setPassword")}>
      <ActionForm
        action={setPassword} hidden={{ token }} submit={t("auth.setPassword")}
        fields={[
          { name: "password", label: t("fields.newPassword"), type: "password", required: true, minLength: 12, autoComplete: "new-password", hint: t("auth.passwordHint") },
          { name: "repeat", label: t("fields.repeatPassword"), type: "password", required: true, autoComplete: "new-password" },
        ]}
      />
    </AuthCard>
  );
}
