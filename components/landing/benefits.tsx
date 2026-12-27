import { FilesIcon, GraduationCapIcon, IdentificationCardIcon, TranslateIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Reveal } from "@/components/ui/reveal";

const supporting = [
  { key: "documents", Icon: FilesIcon, color: "bg-brand text-white" },
  { key: "english", Icon: TranslateIcon, color: "bg-sky text-ink" },
  { key: "visa", Icon: IdentificationCardIcon, color: "bg-rosso text-white" },
] as const;

export function Benefits() {
  const t = useTranslations("benefits");
  return (
    <section id="help" className="container-page py-16 md:py-24">
      <Reveal>
        <h2 className="heading-4 md:heading-2">{t("title")}</h2>
      </Reveal>
      <Reveal className="pt-10 lg:pt-16">
        <div className="group grid overflow-hidden rounded-3xl bg-verde text-white lg:grid-cols-2">
          <div className="flex flex-col justify-between gap-12 p-6 md:p-10">
            <GraduationCapIcon aria-hidden size={64} weight="duotone" />
            <div>
              <h3 className="heading-4 md:heading-3">{t("funding.title")}</h3>
              <p className="max-w-lg pt-3 md:title-2">{t("funding.body")}</p>
            </div>
          </div>
          <div className="relative min-h-64 overflow-hidden lg:min-h-96">
            <Photo name="bicycle" sizes="(min-width: 64rem) 580px, 100vw" className="object-left photo-zoom" />
          </div>
        </div>
      </Reveal>
      <ul className="grid gap-4 pt-4 md:grid-cols-3 md:gap-6 md:pt-6">
        {supporting.map(({ key, Icon, color }, index) => (
          <li key={key}>
            <Reveal delay={index * 80} className="h-full">
              <div className={`flex h-full card-lift flex-col justify-between gap-12 rounded-3xl p-6 ${color}`}>
                <Icon aria-hidden size={48} weight="duotone" />
                <div>
                  <h3 className="heading-5">{t(`${key}.title`)}</h3>
                  <p className="pt-2">{t(`${key}.body`)}</p>
                </div>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </section>
  );
}
