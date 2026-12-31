"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { f, readForm, type ActionResult } from "@/lib/actions";
import {
  changePassword, confirmMfaEnrolment, issueToken, setPasswordWithToken, startPasswordReset, verifyMfa,
} from "@/lib/auth/accounts";
import { clientIp } from "@/lib/auth/ip";
import { getReadySession, getSession } from "@/lib/auth/session";
import { sendAuthEmail } from "@/lib/email";

const invalid = { ok: false, error: "check_fields" } as const;

export async function requestReset(formData: FormData): Promise<ActionResult> {
  const parsed = z.object({ email: f.email }).safeParse(readForm(formData));
  if (!parsed.success) return { ...invalid, fields: { email: "invalid" } };
  const ip = clientIp(await headers());
  // Everything runs after the answer, so neither text nor timing shows whether
  // the account exists (FR-005).
  after(async () => {
    try {
      const user = await startPasswordReset(parsed.data.email, ip);
      if (user) await sendAuthEmail(user, "password_reset", await issueToken(user.id, "password_reset", null));
    } catch (error) {
      console.error("[auth] password reset failed:", error);
    }
  });
  return { ok: true, message: "reset_sent" };
}

const newPassword = z.object({ password: f.password, repeat: z.string() });

export async function setPassword(formData: FormData): Promise<ActionResult> {
  const parsed = newPassword.extend({ token: z.string().max(100) }).safeParse(readForm(formData));
  if (!parsed.success) return { ...invalid, fields: { password: "too_short" } };
  if (parsed.data.password !== parsed.data.repeat) return { ...invalid, fields: { repeat: "no_match" } };
  const ok = await setPasswordWithToken(parsed.data.token, parsed.data.password);
  return ok ? { ok: true, message: "password_set", redirectTo: "/login" } : { ok: false, error: "link_invalid" };
}

export async function updatePassword(formData: FormData): Promise<ActionResult> {
  const session = (await getReadySession("staff")) ?? (await getReadySession("student"));
  if (!session) return { ok: false, error: "signed_out" };
  const parsed = newPassword.extend({ current: z.string().max(200) }).safeParse(readForm(formData));
  if (!parsed.success) return { ...invalid, fields: { password: "too_short" } };
  if (parsed.data.password !== parsed.data.repeat) return { ...invalid, fields: { repeat: "no_match" } };
  const ok = await changePassword(session.id, parsed.data.current, parsed.data.password);
  // Changing it ends every session, this one included.
  return ok ? { ok: true, message: "password_set", redirectTo: "/login" } : { ok: false, error: "wrong_password" };
}

const codeSchema = z.object({ code: z.string().max(40) });

export async function enrolMfa(formData: FormData): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "signed_out" };
  const parsed = codeSchema.safeParse(readForm(formData));
  const codes = parsed.success && !session.has_factor ? await confirmMfaEnrolment(session.id, session.sessionId, parsed.data.code) : null;
  return codes ? { ok: true, message: "mfa_on", codes } : { ok: false, error: "wrong_code" };
}

export async function checkMfa(formData: FormData): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "signed_out" };
  const parsed = codeSchema.safeParse(readForm(formData));
  const ok = parsed.success && (await verifyMfa(session.id, session.sessionId, parsed.data.code));
  return ok ? { ok: true, message: "signing_in", redirectTo: "/account" } : { ok: false, error: "wrong_code" };
}
