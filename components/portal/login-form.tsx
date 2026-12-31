"use client";

import { signIn } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { buttonStyle } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { ActionForm } from "./action-form";

export function LoginForm({ google, failed }: { google: boolean; failed: boolean }) {
  const t = useTranslations("portal") as unknown as (key: string) => string;
  const locale = useLocale();
  const home = `/${locale}/account`;
  const [showFailed, setShowFailed] = useState(failed);

  async function login(formData: FormData): Promise<ActionResult> {
    setShowFailed(false);
    const answer = await signIn("credentials", {
      email: String(formData.get("email")), password: String(formData.get("password")), redirect: false,
    });
    if (!answer?.ok || answer.error) return { ok: false, error: "login_failed" };
    // A full load, so no page kept from before login is shown.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(home);
    return { ok: true, message: "signing_in" };
  }

  return (
    <div className="grid gap-6">
      {showFailed && <p role="alert" className="text-destructive">{t("errors.login_failed")}</p>}
      <ActionForm
        action={login}
        submit={t("auth.login")}
        fields={[
          { name: "email", label: t("fields.email"), type: "email", required: true, autoComplete: "username" },
          { name: "password", label: t("fields.password"), type: "password", required: true, autoComplete: "current-password" },
        ]}
      />
      {google && (
        <button type="button" className={buttonStyle({ variant: "secondary" })} onClick={() => signIn("google", { callbackUrl: home })}>
          {t("auth.google")}
        </button>
      )}
    </div>
  );
}
