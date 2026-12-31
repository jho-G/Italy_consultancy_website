import { redirect } from "next/navigation";
import { updatePassword } from "@/actions/auth";
import { setMyLanguage } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { Card, PageHeader, TextLink } from "@/components/portal/ui";
import { getSession, homePath } from "@/lib/auth/session";
import { getT } from "@/lib/portal";

export default async function SecurityPage({ params }: PageProps<"/[locale]/account/security">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (session.mfa !== "ok") redirect(`/${locale}/mfa`);
  return (
    <main id="content" className="mx-auto grid max-w-2xl gap-6 p-4 md:p-8">
      <TextLink href={homePath(locale, session.kind)}>{t("common.back")}</TextLink>
      <PageHeader title={t("nav.security")} description={session.email} />
      <Card title={t("auth.changePassword")}>
        {session.has_password ? (
          <ActionForm
            action={updatePassword} submit={t("auth.changePassword")}
            fields={[
              { name: "current", label: t("fields.currentPassword"), type: "password", required: true, autoComplete: "current-password" },
              { name: "password", label: t("fields.newPassword"), type: "password", required: true, minLength: 12, autoComplete: "new-password", hint: t("auth.passwordHint") },
              { name: "repeat", label: t("fields.repeatPassword"), type: "password", required: true, autoComplete: "new-password" },
            ]}
          />
        ) : <TextLink href={`/${locale}/forgot-password`}>{t("auth.sendLink")}</TextLink>}
      </Card>
      <Card title={t("mfa.title")}>
        {session.has_factor ? <p>{t("mfa.isOn")}</p> : <TextLink href={`/${locale}/mfa`}>{t("mfa.turnOn")}</TextLink>}
      </Card>
      <Card title={t("fields.preferred_language")}>
        <ActionForm
          action={setMyLanguage} submit={t("common.save")}
          fields={[{ name: "language", label: t("auth.emailLanguage"), type: "select", required: true, defaultValue: session.preferred_language, options: [{ value: "en", label: "English" }, { value: "am", label: "አማርኛ" }] }]}
        />
      </Card>
    </main>
  );
}
