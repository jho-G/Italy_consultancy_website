import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Benefits } from "@/components/landing/benefits";
import { Faq } from "@/components/landing/faq";
import { FinalCta } from "@/components/landing/final-cta";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Journey } from "@/components/landing/journey";
import { Problem } from "@/components/landing/problem";
import { Proof } from "@/components/landing/proof";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Tagline } from "@/components/landing/tagline";
import { isLocale, publishedLocales } from "@/i18n/config";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  return {
    alternates: {
      canonical: `/${locale}`,
      languages: Object.fromEntries(publishedLocales.map((published) => [published, `/${published}`])),
    },
  };
}

export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations();
  return (
    <>
      <SiteHeader />
      <main id="content">
        <Hero />
        <Journey />
        <Problem />
        <Benefits />
        <Tagline text={t("tagline")} />
        <HowItWorks />
        <Proof />
        <Faq />
        <FinalCta />
      </main>
      <SiteFooter />
    </>
  );
}
