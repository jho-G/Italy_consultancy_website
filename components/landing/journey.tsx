import { useTranslations } from "next-intl";
import { Photo, type PhotoName } from "@/components/ui/photo";
import { Reveal } from "@/components/ui/reveal";

const stages = [
  { key: "documents", photo: "homework", offset: "lg:mt-24", crop: "" },
  { key: "university", photo: "duomo", offset: "lg:mt-10", crop: "object-right" },
  { key: "scholarship", photo: "graduation", offset: "", crop: "scale-200 brightness-150" },
  { key: "visa", photo: "window", offset: "lg:mt-10", crop: "" },
  { key: "arrival", photo: "pisa", offset: "lg:mt-24", crop: "" },
] as const satisfies readonly { key: string; photo: PhotoName; offset: string; crop: string }[];

/** The student's journey as a row of arched windows. Phones swipe through it. */
export function Journey() {
  const t = useTranslations("hero");
  return (
    <section aria-labelledby="journey-title" className="overflow-hidden py-16 md:py-24">
      <h2 id="journey-title" className="container-page text-center heading-4 md:heading-2">
        {t("journey")}
      </h2>
      <ol
        tabIndex={0}
        aria-labelledby="journey-title"
        className="container-page flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto pt-10 pb-4 md:scroll-px-8 md:gap-6 lg:grid lg:grid-cols-5 lg:overflow-visible lg:pt-0"
      >
        {stages.map(({ key, photo, offset, crop }, index) => (
          <li key={key} className={`w-48 shrink-0 snap-start lg:w-auto lg:pt-10 ${offset}`}>
            <Reveal delay={index * 80}>
              <div className="group card-lift">
                <div className="relative aspect-3/5 overflow-hidden rounded-t-full bg-sky">
                  <Photo name={photo} sizes={photo === "graduation" ? "1280px" : "400px"} className={`photo-zoom ${crop}`} />
                </div>
                <p className="pt-4 text-center heading-6">{t(`stages.${key}`)}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}
