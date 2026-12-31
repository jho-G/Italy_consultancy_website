import { useTranslations } from "next-intl";

export default function PortalLoading() {
  const t = useTranslations("portal.common");
  return <p role="status" className="p-8 text-muted">{t("loading")}</p>;
}
