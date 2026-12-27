import { CheckIcon, ClockIcon, FlagIcon } from "@phosphor-icons/react/dist/ssr";
import { useTranslations } from "next-intl";

const rows = [
  { item: "passport", status: "done" },
  { item: "transcript", status: "done" },
  { item: "letter", status: "review" },
  { item: "scholarship", status: "next" },
] as const;

const statuses = {
  done: { Icon: CheckIcon, color: "bg-verde text-white" },
  review: { Icon: ClockIcon, color: "bg-sky text-brand-deep" },
  next: { Icon: FlagIcon, color: "bg-rosso text-white" },
};

/** Shows what a plan looks like. Labelled as an example, not a real student. */
export function PlanCard() {
  const t = useTranslations("hero.plan");
  return (
    <div className="animate-rise rounded-3xl bg-white p-6 text-left" style={{ animationDelay: "300ms" }}>
      <p className="heading-6">{t("title")}</p>
      <ul className="grid gap-2 pt-4 md:grid-cols-2 lg:grid-cols-4">
        {rows.map(({ item, status }, index) => {
          const { Icon, color } = statuses[status];
          return (
            <li key={item} className="flex items-center gap-3 rounded-xl bg-mist p-3">
              <span
                className={`flex size-8 shrink-0 animate-pop items-center justify-center rounded-full ${color}`}
                style={{ animationDelay: `${800 + index * 250}ms` }}
              >
                <Icon aria-hidden size={16} weight="bold" />
              </span>
              <span className="flex grow items-center justify-between gap-2 lg:block">
                <span className="title-3">{t(item)}</span>
                <span className="block caption-2 text-muted">{t(status)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
