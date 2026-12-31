import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tests that need PostgreSQL. Run `npm run db:start` first, then `npm run test:db`. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/integration/*.test.ts"],
    globalSetup: "tests/integration/setup.ts",
    testTimeout: 30_000,
    env: {
      DATABASE_URL: "postgresql://app_login:app_login@127.0.0.1:54332/yg_test_integration",
      NEXTAUTH_URL: "http://localhost:3000",
      NEXTAUTH_SECRET: "test-only-secret-test-only-secret-1",
      MFA_ENCRYPTION_KEY: "test-only-mfa-key-test-only-mfa-key",
    },
  },
});
