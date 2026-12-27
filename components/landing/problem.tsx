import { BankIcon, BuildingsIcon, CoinsIcon, GlobeIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Reveal } from "@/components/ui/reveal";

const items = [
  { key: "university", Icon: BankIcon },
  { key: "scholarship", Icon: CoinsIcon },
  { key: "enrolment", Icon: GlobeIcon },
  { key: "embassy", Icon: BuildingsIcon },
] as const;

export function Problem() {
  const t = useTranslations("problem");
  return (
    <section className="bg-mist">
      <div className="container-page grid gap-10 py-16 md:py-24 lg:grid-cols-2 lg:gap-16">
        <Reveal className="group relative min-h-80 overflow-hidden rounded-3xl">
          <Photo name="students" sizes="(min-width: 64rem) 560px, 100vw" className="photo-zoom" />
        </Reveal>
        <div>
          <Reveal>
            <h2 className="whitespace-pre-line heading-4 md:heading-3">{t("title")}</h2>
            <p className="max-w-lg pt-4 text-muted md:title-2">{t("body")}</p>
          </Reveal>
          <ul className="grid gap-4 pt-8 sm:grid-cols-2">
            {items.map(({ key, Icon }, index) => (
              <li key={key}>
                <Reveal delay={index * 80} className="h-full">
                  <div className="h-full card-lift rounded-2xl bg-white p-6">
                    <Icon aria-hidden size={32} weight="duotone" className="text-brand" />
                    <h3 className="pt-4 heading-6">{t(`items.${key}.title`)}</h3>
                    <p className="pt-2 text-muted">{t(`items.${key}.body`)}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
