"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/logo";
import { TelegramButton } from "@/components/ui/telegram-button";

const links = [
  { key: "help", hash: "help" },
  { key: "steps", hash: "steps" },
  { key: "faq", hash: "faq" },
] as const;

export function SiteHeader() {
  const t = useTranslations("nav");
  const common = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // While the menu is open: Escape closes it, the page behind cannot scroll or
  // take focus, and growing to desktop width closes it.
  useEffect(() => {
    if (!open) return;
    const behind = document.querySelectorAll<HTMLElement>("main, footer");
    const desktop = window.matchMedia("(min-width: 48rem)");
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onDesktop = () => setOpen(false);

    behind.forEach((element) => (element.inert = true));
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onDesktop);
    return () => {
      behind.forEach((element) => (element.inert = false));
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onDesktop);
    };
  }, [open]);

  const line = "absolute left-3 h-0.5 w-5 rounded-full bg-ink transition-transform duration-500";

  return (
    <header>
      <div className="fixed inset-x-0 top-4 z-50 flex justify-center px-4">
        <nav
          aria-label={t("label")}
          className="flex w-full items-center justify-between gap-6 rounded-2xl border border-line bg-white/80 p-2 pl-4 backdrop-blur-lg md:w-auto"
        >
          <Link href={`/${locale}`} aria-label={common("home")} onClick={() => setOpen(false)} className="rounded-md py-2">
            <Logo />
          </Link>
          <ul className="hidden items-center md:flex">
            {links.map(({ key, hash }) => (
              <li key={key}>
                <Link
                  href={`/${locale}#${hash}`}
                  className="flex min-h-11 items-center rounded-lg px-3 title-4 text-muted transition-colors hover:bg-mist hover:text-ink active:bg-line"
                >
                  {t(key)}
                </Link>
              </li>
            ))}
          </ul>
          <TelegramButton size="sm" className="max-md:hidden" />
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? t("close") : t("open")}
            onClick={() => setOpen((value) => !value)}
            className="relative size-11 rounded-lg transition hover:bg-mist active:scale-[0.98] md:hidden"
          >
            <span className={`${line} top-4 ${open ? "translate-y-1.25 rotate-45" : ""}`} />
            <span className={`${line} bottom-4 ${open ? "-translate-y-1.25 -rotate-45" : ""}`} />
          </button>
        </nav>
      </div>

      <div
        id="mobile-menu"
        inert={!open}
        className={`fixed inset-0 z-40 flex flex-col justify-between bg-white/95 px-6 pt-24 pb-8 backdrop-blur-2xl transition-opacity duration-500 md:hidden ${open ? "opacity-100" : "opacity-0"}`}
      >
        <ul className="pt-6">
          {links.map(({ key, hash }, index) => (
            <li
              key={key}
              style={{ transitionDelay: open ? `${index * 60}ms` : "0ms" }}
              className={`transition duration-500 ${open ? "" : "opacity-0 motion-safe:translate-y-6"}`}
            >
              <Link href={`/${locale}#${hash}`} onClick={() => setOpen(false)} className="block py-3 heading-4">
                {t(key)}
              </Link>
            </li>
          ))}
        </ul>
        <TelegramButton />
      </div>
    </header>
  );
}
