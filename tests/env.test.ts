import { describe, expect, it } from "vitest";
import { parseAuthEnv, parseDatabaseEnv, parseEmailEnv, parseStorageEnv } from "@/lib/env";

describe("env parsers", () => {
  it("accepts valid postgres URLs", () => {
    const result = parseDatabaseEnv({
      DATABASE_URL: "postgresql://postgres:secret@127.0.0.1:54322/postgres",
    });
    expect(result.DATABASE_URL).toContain("postgresql://");
  });

  it("rejects missing or non-postgres DATABASE_URL", () => {
    expect(() => parseDatabaseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseDatabaseEnv({ DATABASE_URL: "https://example.com" })).toThrow(/postgres/);
  });

  it("enforces secret length and URL format for auth env", () => {
    const secret = "a".repeat(32);
    expect(() =>
      parseAuthEnv({ NEXTAUTH_URL: "not-a-url", NEXTAUTH_SECRET: secret, MFA_ENCRYPTION_KEY: secret }),
    ).toThrow(/NEXTAUTH_URL/);
    expect(() =>
      parseAuthEnv({ NEXTAUTH_URL: "http://localhost:3000", NEXTAUTH_SECRET: "short", MFA_ENCRYPTION_KEY: secret }),
    ).toThrow(/NEXTAUTH_SECRET/);
    expect(
      parseAuthEnv({
        NEXTAUTH_URL: "http://localhost:3000",
        NEXTAUTH_SECRET: secret,
        MFA_ENCRYPTION_KEY: secret,
      }).NEXTAUTH_URL,
    ).toBe("http://localhost:3000");
  });

  it("requires storage and email fields", () => {
    expect(() => parseStorageEnv({})).toThrow(/SUPABASE_URL/);
    expect(() => parseStorageEnv({ SUPABASE_URL: "not-a-url" })).toThrow(/SUPABASE_URL/);
    expect(
      parseStorageEnv({
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SECRET_KEY: "secret",
        SUPABASE_STORAGE_BUCKET: "yg-italy-docs",
      }).SUPABASE_STORAGE_BUCKET,
    ).toBe("yg-italy-docs");
    expect(() => parseEmailEnv({})).toThrow(/RESEND_API_KEY/);
  });
});
