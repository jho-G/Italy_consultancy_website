"use client";

import { useTranslations } from "next-intl";
import { buttonStyle } from "@/components/ui/button";

export default function PortalError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("portal.common");
  return (
    <div role="alert" className="container-page flex flex-col items-start gap-4 py-24">
      <h1 className="heading-5">{t("error")}</h1>
      <button type="button" onClick={reset} className={buttonStyle()}>{t("retry")}</button>
    </div>
  );
}
