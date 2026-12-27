import { PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Placeholder } from "@/components/ui/placeholder";
import { Reveal } from "@/components/ui/reveal";
import { businessFacts } from "@/lib/business-facts";
import { buildFaqJsonLd, faqKeys, serializeJsonLd } from "@/lib/faq";

export function Faq() {
  const t = useTranslations("faq");
  const { price } = businessFacts;
  const entries = faqKeys.map((key) => {
    const answer = t(`items.${key}.answer`);
    return {
      key,
      question: t(`items.${key}.question`),
      answer: key === "price" ? `${answer} ${price ?? ""}`.trim() : answer,
    };
  });
  // Leave the price question out of search data until there is a real price.
  const confirmed = entries.filter(({ key }) => key !== "price" || price !== null);

  return (
    <section id="faq" className="container-page py-16 md:py-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildFaqJsonLd(confirmed)) }}
      />
      <Reveal className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
        <div>
          <h2 className="heading-4 md:heading-3">{t("title")}</h2>
          <p className="pt-4 text-muted">{t("intro")}</p>
          <div className="group relative mt-8 aspect-3/4 overflow-hidden rounded-t-full max-lg:hidden">
            <Photo name="shutters" sizes="350px" className="photo-zoom" />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          {entries.map(({ key, question, answer }, index) => (
            <details key={key} className="group rounded-2xl bg-mist px-6" open={index === 0}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 rounded-md py-6 heading-6 transition-colors hover:text-brand active:text-brand-deep [&::-webkit-details-marker]:hidden">
                {question}
                <PlusIcon
                  aria-hidden
                  size={24}
                  className="shrink-0 text-brand transition-transform duration-500 group-open:rotate-45"
                />
              </summary>
              <p className="max-w-170 pb-6 text-muted">
                {answer} {key === "price" && price === null && <Placeholder name="price" />}
              </p>
            </details>
          ))}
        </div>
      </Reveal>
    </section>
  );
}
