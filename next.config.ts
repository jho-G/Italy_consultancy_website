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
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  // AGENTS.md holds the project's own rules, so Next.js must not edit it.
  agentRules: false,
  experimental: {
    globalNotFound: true,
    agentUpgrade: false,
    // Uploads go through Server Actions. The largest accepted file is 3 MB (FR-017).
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);
