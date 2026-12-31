import { redirect } from "next/navigation";
import { renderSVG } from "uqr";
import { checkMfa, enrolMfa } from "@/actions/auth";
import { ActionForm } from "@/components/portal/action-form";
import { AuthCard } from "@/components/portal/auth-card";
import { getEnrolmentSecret } from "@/lib/auth/accounts";
import { getSession, homePath } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { siteConfig } from "@/lib/site-config";

export default async function MfaPage({ params }: PageProps<"/[locale]/mfa">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (session.mfa === "verify") {
    return (
      <AuthCard locale={locale} title={t("mfa.verifyTitle")} body={t("mfa.verifyBody")}>
        <ActionForm action={checkMfa} submit={t("mfa.verify")} fields={[{ name: "code", label: t("fields.code"), required: true, autoComplete: "one-time-code" }]} />
      </AuthCard>
    );
  }
  // Others may turn it on themselves. With it already on, there is nothing to do.
  const secret = session.has_factor ? null : await getEnrolmentSecret(session.id);
  if (!secret) redirect(homePath(locale, session.kind));
  const label = encodeURIComponent(`${siteConfig.name}:${session.email}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(siteConfig.name)}`;
  return (
    <AuthCard locale={locale} title={t("mfa.enrolTitle")} body={t("mfa.enrolBody")}>
      {/* Drawn here from our own text, so the secret never goes to an outside service. */}
      <div role="img" aria-label={t("mfa.qr")} className="mx-auto w-48" dangerouslySetInnerHTML={{ __html: renderSVG(uri) }} />
      <p className="pt-4 body-6 text-muted">{t("mfa.manual")}</p>
      <p data-testid="mfa-secret" className="pb-6 font-mono break-all">{secret.match(/.{1,4}/g)?.join(" ")}</p>
      <ActionForm action={enrolMfa} submit={t("mfa.turnOn")} fields={[{ name: "code", label: t("fields.code"), required: true, autoComplete: "one-time-code" }]} />
    </AuthCard>
  );
}
