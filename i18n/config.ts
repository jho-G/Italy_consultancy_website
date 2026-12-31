export const locales = ["en", "am"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/**
 * Languages visitors can open in production. Amharic is drafted but stays out
 * until a native speaker has reviewed messages/am.json (SRS NFR-010).
 * Add "am" here to publish it.
 */
export const publishedLocales: readonly Locale[] = ["en"];

/**
 * Drafted languages can be previewed with `npm run dev`, never in a normal
 * build. Only the browser tests set the variable, to check drafts early.
 */
const previewDrafts = process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_TEST_DRAFT_LOCALES === "1";
export const routableLocales: readonly Locale[] = previewDrafts ? locales : publishedLocales;

export function isLocale(value: string | undefined): value is Locale {
  return locales.some((locale) => locale === value);
}
