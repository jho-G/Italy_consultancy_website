import { QuotesIcon, SealCheckIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { Placeholder } from "@/components/ui/placeholder";
import { Reveal } from "@/components/ui/reveal";
import { businessFacts } from "@/lib/business-facts";

export function Proof() {
  const t = useTranslations("proof");
  const { testimonial, visaSuccessRate } = businessFacts;
  return (
    <section className="container-page py-16 md:py-24">
      <Reveal>
        <h2 className="heading-4 md:heading-2">{t("title")}</h2>
        <div className="grid gap-4 pt-10 lg:grid-cols-2 lg:gap-6 lg:pt-16">
          <figure className="flex flex-col justify-between gap-12 rounded-3xl bg-mist p-6 md:p-10">
            <QuotesIcon aria-hidden size={48} weight="fill" className="text-brand" />
            <blockquote className="heading-5 md:heading-4">
              {testimonial?.quote ?? <Placeholder name="testimonial" />}
            </blockquote>
            <figcaption className="text-muted">
              {testimonial ? (
                `${testimonial.name}, ${testimonial.detail}`
              ) : (
                <Placeholder name="student_name" />
              )}
            </figcaption>
          </figure>
          <div className="flex flex-col justify-between gap-12 rounded-3xl bg-brand-deep p-6 text-white md:p-10">
            <SealCheckIcon aria-hidden size={48} weight="duotone" />
            <div>
              <p className="heading-5 md:heading-4">
                {visaSuccessRate ?? <Placeholder name="visa_success_rate" />}
              </p>
              <p className="pt-3">{t("visaRate")}</p>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
