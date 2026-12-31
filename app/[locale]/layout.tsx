import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isLocale, publishedLocales, routableLocales } from "@/i18n/config";
import { businessFacts, isReadyToIndex } from "@/lib/business-facts";
import { fontVariables } from "@/lib/fonts";
import { siteConfig } from "@/lib/site-config";
import "../globals.css";

export const dynamicParams = false;

export function generateStaticParams() {
  return routableLocales.map((locale) => ({ locale }));
}

export const viewport: Viewport = { themeColor: "#ffffff" };

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = await getTranslations({ locale, namespace: "meta" });
  const indexable = isReadyToIndex(businessFacts) && publishedLocales.includes(locale);
  return {
    metadataBase: new URL(siteConfig.url),
    title: t("title"),
    description: t("description"),
    robots: { index: indexable, follow: indexable },
    openGraph: { type: "website", siteName: siteConfig.name, title: t("title"), description: t("description"), locale },
    twitter: { card: "summary_large_image" },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const [t, { nav, common }] = await Promise.all([getTranslations({ locale, namespace: "common" }), getMessages({ locale })]);

  return (
    <html lang={locale} className={fontVariables} data-scroll-behavior="smooth">
      <body>
        <a href="#content" className="sr-only z-60 rounded-lg bg-white px-3 py-2 button-md text-brand focus:not-sr-only focus:fixed focus:top-4 focus:left-4">
          {t("skip")}
        </a>
        {/* Only the header needs copy in the browser, so only its text is sent. */}
        <NextIntlClientProvider locale={locale} messages={{ nav, common }}>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
