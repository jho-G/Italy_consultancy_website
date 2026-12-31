import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { ClientBase } from "pg";
import { withAppUser } from "@/lib/db";
import { loadSessionState, type SessionState } from "./accounts";
import { getAuthOptions } from "./options";

export type MfaState = "ok" | "enrol" | "verify";
export interface AppSession extends SessionState {
  sessionId: string;
  mfa: MfaState;
}

export function mfaState(state: Pick<SessionState, "roles" | "has_factor" | "mfa_verified">): MfaState {
  if (state.has_factor) return state.mfa_verified ? "ok" : "verify";
  return state.roles.includes("super_admin") ? "enrol" : "ok";
}

/** The signed-in account, checked against the database once per request. */
export const getSession = cache(async (): Promise<AppSession | null> => {
  const token = await getServerSession(getAuthOptions());
  if (!token?.uid) return null;
  const state = await loadSessionState(token.uid, token.sv, token.sid);
  return state && { ...state, sessionId: token.sid, mfa: mfaState(state) };
});

/** For Server Actions and Route Handlers: null unless login and MFA are both complete. */
export async function getReadySession(kind: "staff" | "student"): Promise<AppSession | null> {
  const session = await getSession();
  return session?.kind === kind && session.mfa === "ok" ? session : null;
}

export const homePath = (locale: string, kind: "staff" | "student") => `/${locale}/${kind}`;

async function requireKind(locale: string, kind: "staff" | "student"): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (session.mfa !== "ok") redirect(`/${locale}/mfa`);
  if (session.kind !== kind) redirect(homePath(locale, session.kind));
  return session;
}

export const can = (session: AppSession, ...permissions: string[]) => permissions.some((key) => session.permissions.includes(key));

/**
 * Every staff page calls this itself, because a layout check alone does not
 * protect the page inside it. Passing permissions requires at least one.
 */
export async function requireStaff(locale: string, ...permissions: string[]): Promise<AppSession> {
  const session = await requireKind(locale, "staff");
  if (permissions.length > 0 && !can(session, ...permissions)) redirect(`/${locale}/staff?denied=1`);
  return session;
}

export const requireStudent = (locale: string) => requireKind(locale, "student");

/** Runs queries as the signed-in person, so RLS applies to everything inside. */
export const asUser = <T>(session: AppSession, fn: (db: ClientBase) => Promise<T>) =>
  withAppUser({ userId: session.id, role: session.kind === "staff" ? "app_staff" : "app_student" }, fn);
