import { routableLocales, defaultLocale, isLocale, type Locale } from "@/i18n/config";
import { withJobs } from "@/lib/db";
import { getEmailEnv } from "@/lib/env";
import am from "@/messages/portal/am.json";
import en from "@/messages/portal/en.json";

const messages = { en, am };
export type AuthTemplate = "invite" | "password_reset";

const appUrl = () => (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Text follows the person's language. Links use it only if that language is published. */
export function linkFor(language: string, path: string): string {
  const locale = isLocale(language) && routableLocales.includes(language) ? language : defaultLocale;
  return `${appUrl()}/${locale}${path}`;
}

export function renderEmail(language: string, body: string, link: string, button: string) {
  const { emails } = messages[(isLocale(language) ? language : defaultLocale) satisfies Locale];
  // Every value below is our own fixed text or link, never data about a case.
  return {
    text: `${emails.greeting}\n\n${body}\n\n${link}\n\nYG Italy`,
    html: `<p>${emails.greeting}</p><p>${body}</p><p><a href="${link.replace(/&/g, "&amp;")}">${button}</a></p><p>YG Italy</p>`,
  };
}

async function send(to: string, subject: string, content: { text: string; html: string }): Promise<string> {
  if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
    console.info(`[email] not sent (no RESEND_API_KEY)\nTo: ${to}\nSubject: ${subject}\n${content.text}`);
    return "local";
  }
  const env = getEmailEnv();
  const response = await fetch(`${env.RESEND_API_URL}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, ...content }),
  });
  if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  return ((await response.json()) as { id: string }).id;
}

/** Sent directly, not queued: a queue would store the secret link in the database. */
export async function sendAuthEmail(user: { email: string; preferred_language: string }, template: AuthTemplate, token: string) {
  const { emails } = messages[user.preferred_language === "am" ? "am" : "en"];
  const { subject, body, button } = emails[template];
  const link = linkFor(user.preferred_language, `/set-password?token=${token}`);
  await send(user.email, subject, renderEmail(user.preferred_language, body, link, button));
}

/** Sends queued updates. All say only "there is an update", so nothing can leak (FR-045). */
export async function sendQueuedEmails(limit = 20): Promise<{ sent: number; failed: number }> {
  const claimed = await withJobs(async (db) =>
    (await db.query<{ id: string; recipient_email: string; language: string }>("SELECT * FROM app_private.claim_emails($1)", [limit])).rows,
  );
  const results = await Promise.all(
    claimed.map(async ({ id, recipient_email, language }) => {
      const { emails } = messages[language === "am" ? "am" : "en"];
      let providerId: string | null = null;
      let error: string | null = null;
      try {
        const content = renderEmail(language, emails.update.body, linkFor(language, "/student/notifications"), emails.update.button);
        providerId = await send(recipient_email, emails.update.subject, content);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : "Unknown error";
      }
      await withJobs((db) => db.query("SELECT app_private.finish_email($1, $2, $3)", [id, providerId, error]));
      return error === null;
    }),
  );
  return { sent: results.filter(Boolean).length, failed: results.filter((ok) => !ok).length };
}
