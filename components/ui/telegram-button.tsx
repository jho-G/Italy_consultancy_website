import { TelegramLogoIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { siteConfig } from "@/lib/site-config";

const variants = {
  primary: "bg-brand text-white hover:bg-brand-deep focus-visible:outline-brand",
  inverted: "bg-white text-brand hover:bg-mist focus-visible:outline-white",
};

interface TelegramButtonProps {
  variant?: keyof typeof variants;
  size?: "sm" | "md";
  className?: string;
}

/** The page's single primary action. */
export function TelegramButton({ variant = "primary", size = "md", className = "" }: TelegramButtonProps) {
  const t = useTranslations("common");
  return (
    <a
      href={siteConfig.telegram.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 transition active:scale-[0.98] ${size === "sm" ? "button-sm" : "button-md"} ${variants[variant]} ${className}`}
    >
      <TelegramLogoIcon aria-hidden weight="fill" size={20} />
      {t("cta")}
    </a>
  );
}
