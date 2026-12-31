import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { isLocale } from "@/i18n/config";

/**
 * Portal text. Many keys come from database values (`status.${status}`), so
 * keys are plain strings here; tests/portal-messages.test.ts checks they exist.
 */
export type T = (key: string, values?: Record<string, string | number>) => string;

export async function getT(locale: string): Promise<T> {
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  return (await getTranslations({ locale, namespace: "portal" })) as unknown as T;
}

const TIME_ZONE = "Africa/Addis_Ababa";
const tag = (locale: string) => (locale === "am" ? "am-ET" : "en-GB");

/** For SQL dates ("2026-06-01"), which have no time zone. */
export const formatDate = (locale: string, value: string | null | undefined) =>
  value ? new Intl.DateTimeFormat(tag(locale), { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`)) : "–";

export const formatDateTime = (locale: string, value: Date | string | null | undefined) =>
  value ? new Intl.DateTimeFormat(tag(locale), { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(value)) : "–";

/** The value a `datetime-local` input expects, in Addis Ababa time. */
export const toDateTimeInput = (value: Date | null | undefined) =>
  value ? new Date(value.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16) : undefined;

export const PAGE_SIZE = 25;

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function readSearch(searchParams: SearchParams) {
  const raw = await searchParams;
  const get = (key: string) => {
    const value = raw[key];
    return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) || undefined;
  };
  const page = Math.min(10_000, Math.max(1, Number.parseInt(get("page") ?? "1", 10) || 1));
  return { get, page, offset: (page - 1) * PAGE_SIZE };
}

export const isUuid = (value: string | undefined): value is string =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value ?? "");
