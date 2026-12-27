export const locales = ["en", "am"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/**
 * Languages visitors can open in production. Amharic is drafted but stays out
 * until a native speaker has reviewed messages/am.json (SRS NFR-010).
 * Add "am" here to publish it.
 */
export const publishedLocales: readonly Locale[] = ["en"];

/** Drafted languages can be previewed with `npm run dev`, never in a build. */
export const routableLocales: readonly Locale[] =
  process.env.NODE_ENV === "development" ? locales : publishedLocales;

export function isLocale(value: string | undefined): value is Locale {
  return locales.some((locale) => locale === value);
}
