"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";

export interface NavItem {
  href: string;
  label: string;
  count?: number;
}

const itemStyle =
  "flex min-h-11 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 title-4 text-muted transition-colors hover:bg-surface hover:text-foreground aria-[current=page]:bg-surface aria-[current=page]:text-brand";

export function Shell({ title, person, items, languages, children }: {
  title: string; person: string; items: NavItem[]; languages: { code: string; label: string }[]; children: ReactNode;
}) {
  const t = useTranslations("portal") as unknown as (key: string) => string;
  const pathname = usePathname();
  const locale = useLocale();
  const isCurrent = (href: string) =>
    pathname === href || (pathname.startsWith(`${href}/`) && !/^\/[a-z]+\/(staff|student)$/.test(href));

  return (
    <div className="min-h-dvh bg-mist/40 md:grid md:grid-cols-[15rem_1fr]">
      <header className="border-b border-border bg-white md:sticky md:top-0 md:h-dvh md:overflow-y-auto md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-4 p-4 md:block">
          <Logo />
          <p className="body-6 text-muted md:pt-1">{title}</p>
        </div>
        <nav aria-label={title} className="overflow-x-auto px-2 pb-2">
          <ul className="flex gap-1 md:flex-col">
            {items.map(({ href, label, count }) => (
              <li key={href}>
                <Link href={href} aria-current={isCurrent(href) ? "page" : undefined} className={itemStyle}>
                  {label}
                  {count ? <span className="rounded-full bg-rosso px-2 caption-4 text-white">{count}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-wrap items-center justify-between border-t border-border px-2 md:block md:py-2">
          <p className="px-3 py-1 body-6 break-words max-md:hidden">{person}</p>
          <Link href={`/${locale}/account/security`} className={itemStyle}>{t("nav.security")}</Link>
          {languages.filter(({ code }) => code !== locale).map(({ code, label }) => (
            <a key={code} href={pathname.replace(/^\/[a-z]+/, `/${code}`)} lang={code} className={itemStyle}>{label}</a>
          ))}
          <button type="button" className={`${itemStyle} cursor-pointer`} onClick={() => signOut({ callbackUrl: `/${locale}/login` })}>{t("nav.logout")}</button>
        </div>
      </header>
      <main id="content" className="min-w-0 p-4 md:p-8">{children}</main>
    </div>
  );
}
