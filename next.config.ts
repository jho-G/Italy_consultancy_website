import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { defaultLocale } from "./i18n/config";

initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  // The root address forwards to the default language. Doing this here keeps
  // the site fully static, with no proxy (middleware) running per request.
  async redirects() {
    return [{ source: "/", destination: `/${defaultLocale}`, permanent: false }];
  },
  turbopack: { root: import.meta.dirname },
  // AGENTS.md holds the project's own rules, so Next.js must not edit it.
  agentRules: false,
  experimental: { globalNotFound: true, agentUpgrade: false },
};

export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);
