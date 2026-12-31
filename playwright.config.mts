import { defineConfig } from "@playwright/test";
import { localStorageKey } from "./scripts/local-storage-key.mjs";

const PORT = 3100;
const url = `http://localhost:${PORT}`;

/**
 * Browser tests of whole journeys. Run `npm run local:start` first.
 * They use their own database and bucket, and a stand-in for Resend.
 * They run against a production build that also includes drafted languages.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/setup.mts",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  workers: 2,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  outputDir: "test-results",
  use: { baseURL: url, screenshot: "only-on-failure", actionTimeout: 10_000 },
  projects: [
    { name: "en-desktop", use: { locale: "en-GB", viewport: { width: 1280, height: 800 } }, metadata: { locale: "en" } },
    { name: "en-360", use: { locale: "en-GB", viewport: { width: 360, height: 740 }, hasTouch: true }, metadata: { locale: "en" } },
    { name: "am-desktop", use: { locale: "am-ET", viewport: { width: 1280, height: 800 } }, metadata: { locale: "am" } },
    { name: "am-360", use: { locale: "am-ET", viewport: { width: 360, height: 740 }, hasTouch: true }, metadata: { locale: "am" } },
  ],
  webServer: [
    { command: "node tests/support/resend-stub.mjs", url: "http://127.0.0.1:3199", reuseExistingServer: !process.env.CI },
    {
      command: `npx next build && npx next start -H localhost -p ${PORT}`,
      url: `${url}/en/login`,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env: {
        NEXT_PUBLIC_TEST_DRAFT_LOCALES: "1",
        DATABASE_URL: "postgresql://app_login:app_login@127.0.0.1:54332/yg_test_e2e",
        NEXT_PUBLIC_SITE_URL: url,
        NEXTAUTH_URL: url,
        NEXTAUTH_SECRET: "test-only-secret-test-only-secret-1",
        MFA_ENCRYPTION_KEY: "test-only-mfa-key-test-only-mfa-key",
        CRON_SECRET: "test-only-cron-secret-test-only-cron",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
        SUPABASE_URL: "http://127.0.0.1:54331",
        SUPABASE_SECRET_KEY: localStorageKey(),
        SUPABASE_STORAGE_BUCKET: "yg-italy-e2e",
        RESEND_API_URL: "http://127.0.0.1:3199",
        RESEND_API_KEY: "test",
        EMAIL_FROM: "YG Italy <test@example.com>",
      },
    },
  ],
});
