import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Logo } from "@/components/ui/logo";
import { publishedLocales } from "@/i18n/config";
import { siteConfig } from "@/lib/site-config";

const linkStyle =
  "inline-flex min-h-11 items-center rounded-md title-4 text-muted transition-colors hover:text-brand active:text-brand-deep aria-[current=page]:text-ink aria-[current=page]:underline";
const localeNames = { en: "English", am: "አማርኛ" };

export function SiteFooter({ current }: { current?: "privacy" | "terms" }) {
  const t = useTranslations("footer");
  const locale = useLocale();
  return (
    <footer className="container-page flex flex-col gap-8 py-10 md:flex-row md:items-end md:justify-between">
      <div>
        <Logo />
        <p className="max-w-xs pt-3 body-6 text-muted">{t("about")}</p>
      </div>
      <nav aria-label={t("label")}>
        <ul className="flex flex-wrap gap-x-6">
          <li>
            <a href={siteConfig.telegram.url} target="_blank" rel="noopener noreferrer" className={linkStyle}>
              {siteConfig.telegram.handle}
            </a>
          </li>
          <li>
            <a href={siteConfig.phone.url} className={linkStyle}>{siteConfig.phone.display}</a>
          </li>
          {(["privacy", "terms"] as const).map((page) => (
            <li key={page}>
              <Link href={`/${locale}/${page}`} aria-current={current === page ? "page" : undefined} className={linkStyle}>
                {t(page)}
              </Link>
            </li>
          ))}
          {publishedLocales.length > 1 &&
            publishedLocales.filter((other) => other !== locale).map((other) => (
              <li key={other}>
                <a href={`/${other}`} lang={other} className={linkStyle}>{localeNames[other]}</a>
              </li>
            ))}
        </ul>
      </nav>
    </footer>
  );
}
