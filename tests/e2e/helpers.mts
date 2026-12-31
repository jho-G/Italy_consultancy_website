import { expect, type Locator, type Page } from "@playwright/test";
import { createTranslator } from "next-intl";
import { PDFDocument } from "pdf-lib";
import am from "../../messages/portal/am.json" with { type: "json" };
import en from "../../messages/portal/en.json" with { type: "json" };

export const PASSWORD = "four unrelated plain words";

export type T = (key: string, values?: Record<string, string | number>) => string;
export const translator = (locale: string): T =>
  createTranslator({ locale: locale === "am" ? "am" : "en", messages: locale === "am" ? am : en }) as unknown as T;

export async function makePdf(): Promise<Buffer> {
  const document = await PDFDocument.create();
  document.addPage();
  return Buffer.from(await document.save());
}
export const pdfFile = async (name: string) => ({ name, mimeType: "application/pdf", buffer: await makePdf() });

type Value = string | boolean | Awaited<ReturnType<typeof pdfFile>> | string[];

/** Fills and sends the visible form whose button has this text. */
export async function submit(scope: Page | Locator, button: string, values: Record<string, Value> = {}, confirm = false) {
  const page = "page" in scope ? scope.page() : scope;
  const form = scope.locator("form:visible").filter({ has: page.locator("button[type=submit]").getByText(button, { exact: true }) }).first();
  for (const [name, value] of Object.entries(values)) {
    const input = form.locator(`[name="${name}"]`);
    if (Array.isArray(value)) for (const label of value) await form.getByLabel(label, { exact: true }).check();
    else if (typeof value === "boolean") await input.setChecked(value);
    else if (typeof value === "object") await input.setInputFiles(value);
    else if ((await input.evaluate((element) => element.tagName)) === "SELECT") {
      // A visible label or a value both work.
      const option = input.locator("option").filter({ hasText: value });
      await input.selectOption((await option.count()) > 0 ? { index: await option.first().evaluate((o) => (o as HTMLOptionElement).index) } : value);
    } else await input.fill(value);
  }
  await form.locator("button[type=submit]").click();
  if (confirm) await form.getByRole("dialog").getByRole("button", { name: button, exact: true }).click();
  return form;
}

/** Sends a form and waits for its message. */
export async function submitOk(scope: Page | Locator, t: T, button: string, values: Record<string, Value> = {}, { confirm = false, message = "saved" } = {}) {
  const form = await submit(scope, button, values, confirm);
  await expect(form.getByRole("status")).toHaveText(t(`messages.${message}`));
}

export async function open(scope: Page | Locator, label: string) {
  await scope.locator("summary:visible").filter({ hasText: label }).first().click();
}

/** Checks what every page must satisfy: no sideways scrolling and no missing text. */
export async function checkPage(page: Page) {
  await expect(page.locator("h1").first()).toBeVisible();
  const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
  expect(width.content, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(width.screen);
  expect(await page.locator("body").innerText(), `${page.url()} shows a message key`).not.toMatch(/portal\.\w+\.\w+/);
  // Set E2E_SCREENSHOTS to a folder to look through every page afterwards.
  const folder = process.env.E2E_SCREENSHOTS;
  if (folder) {
    const name = new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/, "id").replaceAll("/", "_") + new URL(page.url()).search.replace(/\W/g, "_");
    await page.screenshot({ path: `${folder}/${width.screen}${name}.png`, fullPage: true });
  }
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function emailsTo(address: string): Promise<Email[]> {
  const all = (await (await fetch("http://127.0.0.1:3199/")).json()) as Email[];
  return all.filter((email) => email.to === address);
}

/** The newest set-password link sent to this address, in the tested language. */
export async function linkFor(address: string, locale: string, count = 1): Promise<string> {
  await expect.poll(async () => (await emailsTo(address)).filter((email) => email.text.includes("token=")).length).toBeGreaterThanOrEqual(count);
  const email = (await emailsTo(address)).filter((item) => item.text.includes("token=")).at(-1)!;
  return email.text.match(/https?:\S+/)![0].replace(/\/(en|am)\//, `/${locale}/`);
}

export async function setPasswordAndLogin(page: Page, t: T, link: string, email: string, password = PASSWORD) {
  await page.goto(link);
  await submit(page, t("auth.setPassword"), { password, repeat: password });
  await page.waitForURL(/\/login$/);
  await login(page, t, email, password);
}

export async function login(page: Page, t: T, email: string, password = PASSWORD) {
  await submit(page, t("auth.login"), { email, password });
}
