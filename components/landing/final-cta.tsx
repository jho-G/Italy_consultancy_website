import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Reveal } from "@/components/ui/reveal";
import { TelegramButton } from "@/components/ui/telegram-button";
import { siteConfig } from "@/lib/site-config";

export function FinalCta() {
  const t = useTranslations("final");
  return (
    <section className="container-page pb-6 text-white">
      <Reveal className="group grid overflow-hidden rounded-3xl bg-brand lg:grid-cols-2">
        <div className="p-6 py-12 md:p-16">
          <h2 className="heading-3 md:heading-2">{t("title")}</h2>
          <p className="pt-4 title-2">{t("body")}</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-8">
            <TelegramButton variant="inverted" />
            <p>
              {t("phone")}{" "}
              <a
                href={siteConfig.phone.url}
                className="inline-block rounded-md py-3 body-2 underline underline-offset-4 transition-opacity hover:opacity-80 active:opacity-70"
              >
                {siteConfig.phone.display}
              </a>
            </p>
          </div>
        </div>
        <div className="relative min-h-64 overflow-hidden">
          <Photo name="florence" sizes="(min-width: 64rem) 580px, 100vw" className="photo-zoom" />
        </div>
      </Reveal>
    </section>
  );
}
