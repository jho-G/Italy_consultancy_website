import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale } from "./config";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : defaultLocale;
  const [site, portal] = await Promise.all([import(`../messages/${locale}.json`), import(`../messages/portal/${locale}.json`)]);
  return { locale, timeZone: "Africa/Addis_Ababa", messages: { ...site.default, portal: portal.default } };
});
