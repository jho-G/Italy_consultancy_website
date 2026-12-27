import { useTranslations } from "next-intl";

/** Marks a business fact that still has to be supplied. */
export function Placeholder({ name }: { name: string }) {
  const t = useTranslations("common");
  return (
    <span
      title={t("placeholder")}
      className="inline-block max-w-full break-all rounded-md border border-dashed border-current px-2"
    >
      {`{{${name}}}`}
    </span>
  );
}
