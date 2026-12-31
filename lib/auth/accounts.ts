import type { ClientBase } from "pg";
import { withAuthService } from "@/lib/db";
import { getAuthEnv } from "@/lib/env";
import {
  decrypt, encrypt, hashPassword, matchTotp, newRecoveryCode, newTotpSecret, normalizeRecoveryCode, randomToken, sha256, verifyPassword,
} from "./crypto";

export type TokenPurpose = "invite" | "password_reset";
type AttemptType = "login" | "mfa" | "password_reset";

const WINDOW = "15 minutes";
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 20;
const TOKEN_LIFETIME: Record<TokenPurpose, string> = { invite: "72 hours", password_reset: "1 hour" };
const MFA_SESSION_LIFETIME = "12 hours";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const logEvent = (db: ClientBase, actor: string | null, action: string, metadata: object = {}) =>
  db.query("SELECT app_private.log_security_event($1, $2, $3)", [actor, action, metadata]);

/** Records a refused request outside the caller's rolled back transaction. */
export const logAccessDenied = (userId: string, metadata: object) =>
  withAuthService((db) => logEvent(db, userId, "access_denied", metadata));

export const logLogout = (userId: string) => withAuthService((db) => logEvent(db, userId, "logout"));

/**
 * Saves the attempt as failed before checking anything, so parallel guesses
 * cannot all pass the limit. `markSucceeded` corrects it afterwards.
 */
async function startAttempt(type: AttemptType, identifier: string, ip: string | null) {
  return withAuthService(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO app_auth.login_attempts (attempt_type, identifier, ip_address, succeeded)
       VALUES ($1, $2, $3, false) RETURNING id`,
      [type, identifier, ip],
    );
    const counts = await db.query<{ account: number; ip: number }>(
      `SELECT
         (SELECT count(*)::int FROM app_auth.login_attempts
          WHERE attempt_type = $1 AND identifier = $2 AND NOT succeeded AND attempted_at > now() - $4::interval
            AND attempted_at > coalesce((SELECT max(attempted_at) FROM app_auth.login_attempts
              WHERE attempt_type = $1 AND identifier = $2 AND succeeded), '-infinity')) AS account,
         (SELECT count(*)::int FROM app_auth.login_attempts
          WHERE attempt_type = $1 AND ip_address = $3 AND NOT succeeded AND attempted_at > now() - $4::interval) AS ip`,
      [type, identifier, ip, WINDOW],
    );
    const { account, ip: fromIp } = counts.rows[0]!;
    return { id: rows[0]!.id, allowed: account <= MAX_PER_ACCOUNT && fromIp <= MAX_PER_IP };
  });
}

const markSucceeded = (db: ClientBase, attemptId: string) =>
  db.query("UPDATE app_auth.login_attempts SET succeeded = true WHERE id = $1", [attemptId]);

/** Returns the user id, or null for every kind of failure (FR-054). */
export async function loginWithPassword(email: string, password: string, ip: string | null): Promise<string | null> {
  const identifier = normalizeEmail(email);
  const attempt = await startAttempt("login", identifier, ip);
  if (!attempt.allowed) {
    await withAuthService((db) => logEvent(db, null, "login_failed", { reason: "rate_limited" }));
    return null;
  }
  const account = await withAuthService(async (db) => {
    const { rows } = await db.query<{ id: string; is_active: boolean; password_hash: string | null }>(
      `SELECT p.id, p.is_active, c.password_hash FROM public.profiles AS p
       LEFT JOIN app_auth.credentials AS c ON c.user_id = p.id WHERE p.email = $1`,
      [identifier],
    );
    return rows[0];
  });
  // Always hash, even for unknown emails, so timing reveals nothing.
  const passwordOk = await verifyPassword(password, account?.password_hash);
  const ok = Boolean(account?.is_active && passwordOk);
  await withAuthService(async (db) => {
    if (ok) await markSucceeded(db, attempt.id);
    await logEvent(db, account?.id ?? null, ok ? "login" : "login_failed", { method: "password" });
  });
  return ok ? account!.id : null;
}

/** Links on the first verified login, then matches only Google's permanent id (FR-055). */
export async function loginWithGoogle(google: { sub: string; email?: string; emailVerified: boolean }): Promise<string | null> {
  return withAuthService(async (db) => {
    const linked = await db.query<{ id: string; is_active: boolean }>(
      `SELECT p.id, p.is_active FROM app_auth.google_accounts AS g
       JOIN public.profiles AS p ON p.id = g.user_id WHERE g.google_sub = $1`,
      [google.sub],
    );
    let userId = linked.rows[0]?.is_active ? linked.rows[0].id : null;
    if (!linked.rows[0] && google.email && google.emailVerified) {
      const email = normalizeEmail(google.email);
      const created = await db.query<{ user_id: string }>(
        `INSERT INTO app_auth.google_accounts (user_id, google_sub, verified_email)
         SELECT p.id, $1, $2 FROM public.profiles AS p WHERE p.email = $2 AND p.is_active
         ON CONFLICT DO NOTHING RETURNING user_id`,
        [google.sub, email],
      );
      userId = created.rows[0]?.user_id ?? null;
      if (userId) await logEvent(db, userId, "google_linked");
    }
    await logEvent(db, userId, userId ? "login" : "login_failed", { method: "google" });
    return userId;
  });
}

export async function findGoogleUser(sub: string): Promise<string | null> {
  return withAuthService(async (db) => {
    const { rows } = await db.query<{ user_id: string }>("SELECT user_id FROM app_auth.google_accounts WHERE google_sub = $1", [sub]);
    return rows[0]?.user_id ?? null;
  });
}

export async function getSessionVersion(userId: string): Promise<number | null> {
  return withAuthService(async (db) => {
    const { rows } = await db.query<{ session_version: number }>(
      "SELECT session_version FROM public.profiles WHERE id = $1 AND is_active", [userId],
    );
    return rows[0]?.session_version ?? null;
  });
}

/** Creates a single-use link token. Only its hash is stored, and older links stop working. */
export async function issueToken(userId: string, purpose: TokenPurpose, createdBy: string | null): Promise<string> {
  const token = randomToken();
  await withAuthService(async (db) => {
    await db.query(
      `UPDATE app_auth.auth_tokens SET invalidated_at = now()
       WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND invalidated_at IS NULL`,
      [userId, purpose],
    );
    await db.query(
      `INSERT INTO app_auth.auth_tokens (user_id, purpose, token_hash, expires_at, created_by)
       VALUES ($1, $2, $3, now() + $4::interval, $5)`,
      [userId, purpose, sha256(token), TOKEN_LIFETIME[purpose], createdBy],
    );
  });
  return token;
}

const VALID_TOKEN = `
  FROM app_auth.auth_tokens AS t JOIN public.profiles AS p ON p.id = t.user_id AND p.is_active
  WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.invalidated_at IS NULL AND t.expires_at > now()`;

export async function isTokenValid(token: string): Promise<boolean> {
  return withAuthService(async (db) => (await db.query(`SELECT 1 ${VALID_TOKEN}`, [sha256(token)])).rowCount === 1);
}

async function storePassword(db: ClientBase, userId: string, passwordHash: string) {
  await db.query(
    `INSERT INTO app_auth.credentials (user_id, password_hash) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET password_hash = excluded.password_hash, password_updated_at = now()`,
    [userId, passwordHash],
  );
  // Every existing session ends (FR-005), and so does every open link.
  await db.query("UPDATE public.profiles SET session_version = session_version + 1 WHERE id = $1", [userId]);
  await db.query(
    "UPDATE app_auth.auth_tokens SET invalidated_at = now() WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL", [userId],
  );
  await db.query("DELETE FROM app_auth.mfa_sessions WHERE user_id = $1", [userId]);
  await logEvent(db, userId, "password_changed");
}

export async function setPasswordWithToken(token: string, password: string): Promise<boolean> {
  if (!(await isTokenValid(token))) return false;
  const passwordHash = await hashPassword(password);
  return withAuthService(async (db) => {
    // Claiming the token in one statement stops two requests from both using it.
    const { rows } = await db.query<{ user_id: string }>(
      `UPDATE app_auth.auth_tokens SET used_at = now() WHERE id = (SELECT t.id ${VALID_TOKEN} FOR UPDATE OF t) AND used_at IS NULL
       RETURNING user_id`,
      [sha256(token)],
    );
    if (!rows[0]) return false;
    await storePassword(db, rows[0].user_id, passwordHash);
    return true;
  });
}

export async function changePassword(userId: string, current: string, next: string): Promise<boolean> {
  const attempt = await startAttempt("login", userId, null);
  if (!attempt.allowed) return false;
  const stored = await withAuthService(async (db) => {
    const { rows } = await db.query<{ password_hash: string }>("SELECT password_hash FROM app_auth.credentials WHERE user_id = $1", [userId]);
    return rows[0]?.password_hash;
  });
  if (!(await verifyPassword(current, stored))) return false;
  const passwordHash = await hashPassword(next);
  await withAuthService(async (db) => {
    await markSucceeded(db, attempt.id);
    await storePassword(db, userId, passwordHash);
  });
  return true;
}

/** Returns who to email, or null. The caller must show the same message either way (FR-005). */
export async function startPasswordReset(email: string, ip: string | null) {
  const identifier = normalizeEmail(email);
  if (!(await startAttempt("password_reset", identifier, ip)).allowed) return null;
  return withAuthService(async (db) => {
    const { rows } = await db.query<{ id: string; email: string; preferred_language: string }>(
      "SELECT id, email, preferred_language FROM public.profiles WHERE email = $1 AND is_active", [identifier],
    );
    await logEvent(db, rows[0]?.id ?? null, "password_reset_requested");
    return rows[0] ?? null;
  });
}

// ---------------------------------------------------------------------------
// MFA
// ---------------------------------------------------------------------------

/** Returns the pending secret, creating it once, so reloading keeps the same QR code. */
export async function getEnrolmentSecret(userId: string): Promise<string | null> {
  const key = getAuthEnv().MFA_ENCRYPTION_KEY;
  return withAuthService(async (db) => {
    await db.query(
      `INSERT INTO app_auth.mfa_factors (user_id, encrypted_secret) VALUES ($1, $2) ON CONFLICT (user_id, factor_type) DO NOTHING`,
      [userId, encrypt(newTotpSecret(), key, userId)],
    );
    const { rows } = await db.query<{ encrypted_secret: string }>(
      "SELECT encrypted_secret FROM app_auth.mfa_factors WHERE user_id = $1 AND verified_at IS NULL", [userId],
    );
    return rows[0] ? decrypt(rows[0].encrypted_secret, key, userId) : null;
  });
}

const openMfaSession = (db: ClientBase, userId: string, sessionId: string) =>
  db.query(
    `INSERT INTO app_auth.mfa_sessions (session_id, user_id, expires_at) VALUES ($1, $2, now() + $3::interval)
     ON CONFLICT (session_id) DO UPDATE SET verified_at = now(), expires_at = excluded.expires_at`,
    [sessionId, userId, MFA_SESSION_LIFETIME],
  );

/** Accepts each time step once: the update only matches a newer step than the last (NFR-017). */
async function useTotp(db: ClientBase, userId: string, code: string, verified: boolean): Promise<boolean> {
  const { rows } = await db.query<{ encrypted_secret: string }>(
    "SELECT encrypted_secret FROM app_auth.mfa_factors WHERE user_id = $1 AND (verified_at IS NOT NULL) = $2", [userId, verified],
  );
  if (!rows[0]) return false;
  const step = matchTotp(decrypt(rows[0].encrypted_secret, getAuthEnv().MFA_ENCRYPTION_KEY, userId), code);
  if (step === null) return false;
  const used = await db.query(
    `UPDATE app_auth.mfa_factors SET last_used_step = $2, verified_at = coalesce(verified_at, now())
     WHERE user_id = $1 AND (verified_at IS NOT NULL) = $3 AND (last_used_step IS NULL OR last_used_step < $2)`,
    [userId, step, verified],
  );
  return used.rowCount === 1;
}

/** Finishes enrolment and returns the recovery codes. They are shown once and stored hashed. */
export async function confirmMfaEnrolment(userId: string, sessionId: string, code: string): Promise<string[] | null> {
  const attempt = await startAttempt("mfa", userId, null);
  if (!attempt.allowed) return null;
  return withAuthService(async (db) => {
    if (!(await useTotp(db, userId, code.replace(/\s/g, ""), false))) {
      await logEvent(db, userId, "mfa_failed");
      return null;
    }
    const codes = Array.from({ length: 10 }, newRecoveryCode);
    await db.query("DELETE FROM app_auth.mfa_recovery_codes WHERE user_id = $1", [userId]);
    await db.query(
      "INSERT INTO app_auth.mfa_recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])",
      [userId, codes.map((item) => sha256(normalizeRecoveryCode(item)))],
    );
    await markSucceeded(db, attempt.id);
    await openMfaSession(db, userId, sessionId);
    await logEvent(db, userId, "mfa_enrolled");
    return codes;
  });
}

export async function verifyMfa(userId: string, sessionId: string, input: string): Promise<boolean> {
  const attempt = await startAttempt("mfa", userId, null);
  if (!attempt.allowed) return false;
  return withAuthService(async (db) => {
    const code = input.replace(/\s/g, "");
    const ok = /^\d{6}$/.test(code)
      ? await useTotp(db, userId, code, true)
      : (await db.query(
          "UPDATE app_auth.mfa_recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL",
          [userId, sha256(normalizeRecoveryCode(code))],
        )).rowCount === 1;
    if (ok) {
      await markSucceeded(db, attempt.id);
      await openMfaSession(db, userId, sessionId);
    }
    await logEvent(db, userId, ok ? "mfa_verified" : "mfa_failed");
    return ok;
  });
}

/** For someone who lost their phone and codes. The caller checks permission. */
export async function resetMfa(userId: string, actorId: string): Promise<void> {
  await withAuthService(async (db) => {
    await db.query("DELETE FROM app_auth.mfa_factors WHERE user_id = $1", [userId]);
    await db.query("DELETE FROM app_auth.mfa_recovery_codes WHERE user_id = $1", [userId]);
    await db.query("DELETE FROM app_auth.mfa_sessions WHERE user_id = $1", [userId]);
    await db.query("UPDATE public.profiles SET session_version = session_version + 1 WHERE id = $1", [userId]);
    await logEvent(db, actorId, "mfa_reset", { user_id: userId });
  });
}

export interface SessionState {
  id: string;
  kind: "staff" | "student";
  full_name: string;
  email: string;
  preferred_language: "en" | "am";
  roles: string[];
  permissions: string[];
  has_password: boolean;
  has_factor: boolean;
  mfa_verified: boolean;
}

/** Read on every request: a token alone never proves an account is still valid (FR-006). */
export async function loadSessionState(userId: string, sessionVersion: number, sessionId: string): Promise<SessionState | null> {
  return withAuthService(async (db) => {
    const { rows } = await db.query<SessionState>(
      `SELECT p.id, p.kind, p.full_name, p.email, p.preferred_language,
         ARRAY(SELECT r.key FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = p.id) AS roles,
         ARRAY(SELECT DISTINCT pe.key FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_id = ur.role_id
               JOIN public.permissions pe ON pe.id = rp.permission_id WHERE ur.user_id = p.id) AS permissions,
         EXISTS (SELECT 1 FROM app_auth.credentials c WHERE c.user_id = p.id) AS has_password,
         EXISTS (SELECT 1 FROM app_auth.mfa_factors f WHERE f.user_id = p.id AND f.verified_at IS NOT NULL) AS has_factor,
         EXISTS (SELECT 1 FROM app_auth.mfa_sessions m WHERE m.user_id = p.id AND m.session_id = $3 AND m.expires_at > now()) AS mfa_verified
       FROM public.profiles p WHERE p.id = $1 AND p.session_version = $2 AND p.is_active`,
      [userId, sessionVersion, sessionId],
    );
    return rows[0] ?? null;
  });
}
