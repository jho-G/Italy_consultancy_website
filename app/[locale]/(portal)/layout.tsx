import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { siteConfig } from "@/lib/site-config";

// Portal pages depend on who is signed in, so none may be built ahead of time.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("title")} | ${siteConfig.name}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function PortalLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const { portal } = await getMessages({ locale });
  return (
    <NextIntlClientProvider locale={locale} messages={{ portal } as never}>
      <p className="bg-foreground px-4 py-1 text-center body-6 text-white">Demo site. All people, dates and results are invented. Do not enter real personal data.</p>
      {children}
    </NextIntlClientProvider>
  );
}
