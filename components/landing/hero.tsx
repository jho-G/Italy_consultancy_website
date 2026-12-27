import { useTranslations } from "next-intl";
import { Photo } from "@/components/ui/photo";
import { Placeholder } from "@/components/ui/placeholder";
import { TelegramButton } from "@/components/ui/telegram-button";
import { businessFacts } from "@/lib/business-facts";
import { PlanCard } from "./plan-card";

export function Hero() {
  const t = useTranslations("hero");
  return (
    <section className="relative isolate overflow-hidden">
      <div className="absolute inset-0 -z-10 animate-settle">
        <Photo name="arno" sizes="100vw" priority className="object-bottom" />
      </div>
      <div className="container-page flex flex-col justify-between gap-24 pt-32 pb-8 md:min-h-svh md:text-center">
        <div className="mx-auto max-w-170">
          <h1 className="animate-rise pb-1 text-hero heading-3 md:whitespace-pre-line md:heading-1">{t("title")}</h1>
          <div className="animate-rise" style={{ animationDelay: "120ms" }}>
            <p className="mx-auto max-w-lg pt-6 body-2 md:title-2">{t("subtitle")}</p>
            <TelegramButton className="mt-6" />
            <p className="pt-4 caption-1">
              {businessFacts.studentsPlaced ?? <Placeholder name="students_placed" />} {t("proof")}
            </p>
          </div>
        </div>
        <PlanCard />
      </div>
    </section>
  );
}
