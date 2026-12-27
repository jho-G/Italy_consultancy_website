import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Reveal } from "@/components/ui/reveal";

const steps = [
  { key: "one", photo: "coffee", color: "bg-brand", crop: "" },
  { key: "two", photo: "homework", color: "bg-verde", crop: "" },
  { key: "three", photo: "balconies", color: "bg-rosso", crop: "-scale-x-100" },
] as const;

export function HowItWorks() {
  const t = useTranslations("steps");
  return (
    <section id="steps" className="bg-mist">
      <div className="container-page py-16 md:py-24">
        <Reveal>
          <h2 className="heading-4 md:heading-2">{t("title")}</h2>
        </Reveal>
        <ol className="grid gap-6 pt-10 md:grid-cols-3 md:pt-16">
          {steps.map(({ key, photo, color, crop }, index) => (
            <li key={key}>
              <Reveal delay={index * 80} className="h-full">
                <div className="group h-full card-lift overflow-hidden rounded-3xl bg-white">
                  <div className="relative">
                    <div className="relative aspect-3/2 overflow-hidden">
                      <Photo name={photo} sizes="(min-width: 48rem) 380px, 100vw" className={`object-bottom photo-zoom ${crop}`} />
                    </div>
                    <span
                      aria-hidden
                      className={`absolute bottom-0 left-6 flex h-20 w-16 items-end justify-center rounded-t-full pb-3 text-white heading-5 ${color}`}
                    >
                      {index + 1}
                    </span>
                  </div>
                  <div className="p-6">
                    <h3 className="heading-5">{t(`${key}.title`)}</h3>
                    <p className="pt-2 text-muted">{t(`${key}.body`)}</p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
