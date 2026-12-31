import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decrypt, encrypt, hashPassword, matchTotp, newRecoveryCode, newTotpSecret, normalizeRecoveryCode, totpAt, verifyPassword } from "@/lib/auth/crypto";
import { clientIp } from "@/lib/auth/ip";
import { toCsv } from "@/lib/csv";
import { linkFor, renderEmail } from "@/lib/email";
import { parseEmailEnv, parseJobsEnv } from "@/lib/env";
import { checkFile, cleanFilename, IMAGE_MAX_BYTES, PDF_MAX_BYTES } from "@/lib/files";
import { nextStep } from "@/lib/next-step";
import { formatDate, readSearch, toDateTimeInput } from "@/lib/portal";

afterEach(() => vi.unstubAllEnvs());

describe("passwords", () => {
  it("accepts only the right password and salts every hash", async () => {
    const [first, second] = await Promise.all([hashPassword("correct horse battery"), hashPassword("correct horse battery")]);
    expect(first).not.toBe(second);
    expect(await verifyPassword("correct horse battery", first)).toBe(true);
    expect(await verifyPassword("wrong horse battery", first)).toBe(false);
    expect(await verifyPassword("anything", undefined)).toBe(false);
  });
});

describe("two-step codes", () => {
  // RFC 6238 appendix B, SHA-1, cut to 6 digits. The secret is "12345678901234567890".
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  it.each([[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [2000000000, "279037"]])("matches the RFC at %i s", (seconds, code) => {
    expect(totpAt(secret, Math.floor(seconds / 30))).toBe(code);
  });

  it("allows one step of clock drift and no more", () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(matchTotp(secret, totpAt(secret, step - 2), now)).toBeNull();
    expect(matchTotp(secret, "", now)).toBeNull();
  });

  it("makes secrets and recovery codes that survive typing", () => {
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const code = newRecoveryCode();
    expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    expect(normalizeRecoveryCode(` ${code.toLowerCase().replaceAll("-", " ")}`)).toBe(normalizeRecoveryCode(code));
  });

  it("encrypts for one user only and notices changes", () => {
    const sealed = encrypt("SECRET", "key", "user-1");
    expect(decrypt(sealed, "key", "user-1")).toBe("SECRET");
    expect(() => decrypt(sealed, "key", "user-2")).toThrow();
    expect(() => decrypt(sealed, "other", "user-1")).toThrow();
  });
});

describe("files", () => {
  const pdf = async () => {
    const document = await PDFDocument.create();
    document.addPage();
    return document.save();
  };
  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

  it("accepts real files and counts PDF pages", async () => {
    expect(await checkFile(await pdf(), "pdf")).toEqual({ mime: "application/pdf", extension: "pdf", pages: 1 });
    expect(await checkFile(png, "image")).toMatchObject({ mime: "image/png" });
  });

  it.each([
    ["an empty file", new Uint8Array(), "pdf", "file_missing"],
    ["a web page named .pdf", new TextEncoder().encode("<html><script>alert(1)</script></html>"), "pdf", "file_wrong_type"],
    ["a PDF header with nothing behind it", new TextEncoder().encode("%PDF-1.7\nhello"), "pdf", "file_corrupt"],
    ["an image where a PDF is needed", png, "pdf", "file_wrong_type"],
    ["half an image", png.slice(0, 50), "image", "file_corrupt"],
    ["a large PDF", new Uint8Array(PDF_MAX_BYTES + 1), "pdf", "file_too_large"],
    ["a large image", new Uint8Array(IMAGE_MAX_BYTES + 1), "image", "file_too_large"],
  ] as const)("refuses %s", async (_name, bytes, format, problem) => {
    await expect(checkFile(bytes, format)).rejects.toMatchObject({ problem });
  });

  it("refuses a cut-off PDF", async () => {
    const whole = await pdf();
    await expect(checkFile(whole.slice(0, whole.length / 3), "pdf")).rejects.toMatchObject({ problem: "file_corrupt" });
  });

  it("cleans names", () => {
    expect(cleanFilename("../../etc/pass\u202Ewd.pdf")).toBe("....etcpasswd.pdf");
    expect(cleanFilename("ፓስፖርት.pdf")).toBe("ፓስፖርት.pdf");
    expect(cleanFilename("///")).toBe("file");
  });
});

describe("CSV", () => {
  it("quotes values and stops spreadsheet formulas", () => {
    expect(toCsv([{ name: '=HYPERLINK("x")', note: "a,b", empty: null }, { name: "አበበ", note: "+1", empty: 0 }])).toBe(
      "\ufeffname,note,empty\r\n\"'=HYPERLINK(\"\"x\"\")\",\"a,b\",\r\nአበበ,'+1,0",
    );
  });
});

describe("next step", () => {
  const base = { caseStatus: "active", documents: [], applications: [], preEnrolments: [], scholarships: [] };
  const doc = (id: string, status: string, is_required = true) => ({ id, status, is_required });

  it("puts rejected documents before missing ones", () => {
    expect(nextStep({ ...base, documents: [doc("a", "missing"), doc("b", "rejected")] })).toEqual({ key: "fix_document", documentId: "b", count: 1 });
    expect(nextStep({ ...base, documents: [doc("a", "missing"), doc("b", "missing", false)] })).toEqual({ key: "upload_document", documentId: "a", count: 1 });
  });

  it("mentions requests, then says there is nothing to do", () => {
    expect(nextStep({ ...base, applications: [{ visible_status: "additional_information_requested" }] }).key).toBe("info_requested");
    expect(nextStep(base).key).toBe("working");
    expect(nextStep({ ...base, caseStatus: "completed", documents: [doc("a", "missing")] }).key).toBe("completed");
  });
});

describe("requests", () => {
  it("trusts only the address Cloudflare sets", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.1" }))).toBeNull();
    expect(clientIp(new Headers({ "cf-connecting-ip": "203.0.113.1" }))).toBe("203.0.113.1");
    expect(clientIp({ "cf-connecting-ip": "not an address" })).toBeNull();
  });

  it("reads page numbers safely", async () => {
    expect(await readSearch(Promise.resolve({ page: "-4" }))).toMatchObject({ page: 1, offset: 0 });
    expect(await readSearch(Promise.resolve({ page: ["3", "9"] }))).toMatchObject({ page: 3, offset: 50 });
  });

  it("keeps dates on their day and times in Addis Ababa", () => {
    expect(formatDate("en", "2027-06-01")).toBe("1 Jun 2027");
    expect(toDateTimeInput(new Date("2027-06-01T22:30:00Z"))).toBe("2027-06-02T01:30");
  });
});

describe("email", () => {
  it("links to a published language and escapes the address", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://example.com/");
    expect(linkFor("en", "/login")).toBe("https://example.com/en/login");
    // Amharic pages are not published yet, so the link must not lead to a 404.
    expect(linkFor("am", "/login")).toBe("https://example.com/en/login");
    expect(renderEmail("am", "B", "https://example.com/?a=1&b=2", "Go").html).toContain('href="https://example.com/?a=1&amp;b=2"');
  });

  it("checks settings", () => {
    expect(parseEmailEnv({ RESEND_API_KEY: "k", EMAIL_FROM: "a@example.com" }).RESEND_API_URL).toBe("https://api.resend.com");
    expect(() => parseJobsEnv({ CRON_SECRET: "short" })).toThrow(/CRON_SECRET/);
  });
});
