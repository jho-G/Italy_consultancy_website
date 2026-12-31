import type { Locale } from "./i18n/config";
import type messages from "./messages/en.json";
import type portal from "./messages/portal/en.json";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages & { portal: typeof portal };
  }
}
