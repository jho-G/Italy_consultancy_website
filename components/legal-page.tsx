import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";

const sections = {
  privacy: ["site", "contact", "requests"],
  terms: ["site", "decisions", "service"],
} as const;

function Section({ title, body }: { title: string; body: string }) {
  return (
    <section className="pt-10">
      <h2 className="heading-5">{title}</h2>
      <p className="pt-3 text-muted">{body}</p>
    </section>
  );
}

export function LegalPage({ page }: { page: keyof typeof sections }) {
  const t = useTranslations("legal");
  const locale = useLocale();
  return (
    <>
      <SiteHeader />
      <main id="content" className="container-page pt-32 pb-24">
        <article className="max-w-170">
          <h1 className="heading-3 md:heading-2">{t(`${page}.title`)}</h1>
          {page === "privacy"
            ? sections.privacy.map((key) => (
                <Section key={key} title={t(`privacy.sections.${key}.title`)} body={t(`privacy.sections.${key}.body`)} />
              ))
            : sections.terms.map((key) => (
                <Section key={key} title={t(`terms.sections.${key}.title`)} body={t(`terms.sections.${key}.body`)} />
              ))}
          <Link href={`/${locale}`} className="mt-10 inline-flex min-h-11 items-center rounded-md button-md text-brand underline underline-offset-4 transition-colors hover:text-brand-deep active:text-ink">
            {t("back")}
          </Link>
        </article>
      </main>
      <SiteFooter current={page} />
    </>
  );
}
