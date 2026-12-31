import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  changePassword, confirmMfaEnrolment, getEnrolmentSecret, isTokenValid, issueToken, loadSessionState, loginWithGoogle, loginWithPassword,
  resetMfa, setPasswordWithToken, startPasswordReset, verifyMfa,
} from "@/lib/auth/accounts";
import { totpAt } from "@/lib/auth/crypto";
import { mfaState } from "@/lib/auth/session";
import { withAppUser, withAuthService, withJobs } from "@/lib/db";

const owner = new pg.Client({ connectionString: "postgresql://postgres:postgres@127.0.0.1:54332/yg_test_integration" });
const PASSWORD = "four unrelated plain words";
let user: { id: string; email: string };

beforeAll(() => owner.connect());
afterAll(() => owner.end());

async function createStaff(roleKey = "counselor") {
  const id = randomUUID();
  const email = `${id}@test.local`;
  await owner.query("INSERT INTO public.profiles (id, email, full_name, kind) VALUES ($1, $2, 'Test Person', 'staff')", [id, email]);
  await owner.query("INSERT INTO public.user_roles (user_id, role_id) SELECT $1, id FROM public.roles WHERE key = $2", [id, roleKey]);
  return { id, email };
}
const givePassword = async (id: string) => setPasswordWithToken(await issueToken(id, "invite", null), PASSWORD);
const versionOf = async (id: string) => (await owner.query("SELECT session_version FROM public.profiles WHERE id = $1", [id])).rows[0].session_version as number;
const eventsOf = async (id: string) =>
  (await owner.query("SELECT action FROM public.audit_log WHERE actor_id = $1 AND record_id IS NULL ORDER BY created_at", [id])).rows.map((row) => row.action as string);

beforeEach(async () => {
  user = await createStaff();
});

describe("links and passwords", () => {
  it("sets a password once and then refuses the same link", async () => {
    const token = await issueToken(user.id, "invite", null);
    expect(await setPasswordWithToken(token, PASSWORD)).toBe(true);
    expect(await setPasswordWithToken(token, PASSWORD)).toBe(false);
    expect(await loginWithPassword(` ${user.email.toUpperCase()} `, PASSWORD, null)).toBe(user.id);
    expect(await eventsOf(user.id)).toEqual(expect.arrayContaining(["password_changed", "login"]));
  });

  it("lets only one of two parallel uses win", async () => {
    const token = await issueToken(user.id, "invite", null);
    const results = await Promise.all([setPasswordWithToken(token, PASSWORD), setPasswordWithToken(token, PASSWORD)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("refuses expired, replaced and unknown links", async () => {
    const old = await issueToken(user.id, "password_reset", null);
    const current = await issueToken(user.id, "password_reset", null);
    expect(await isTokenValid(old)).toBe(false);
    expect(await isTokenValid(current)).toBe(true);
    await owner.query("UPDATE app_auth.auth_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second' WHERE user_id = $1", [user.id]);
    expect(await isTokenValid(current)).toBe(false);
    expect(await isTokenValid("made-up")).toBe(false);
  });

  it("never stores a link token or password in readable form", async () => {
    const token = await issueToken(user.id, "invite", null);
    await setPasswordWithToken(token, PASSWORD);
    const { rows } = await owner.query(
      "SELECT t.token_hash, c.password_hash FROM app_auth.auth_tokens t JOIN app_auth.credentials c USING (user_id) WHERE t.user_id = $1", [user.id],
    );
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(JSON.stringify(rows)).not.toContain(PASSWORD);
  });

  it("ends other sessions when the password changes", async () => {
    await givePassword(user.id);
    const version = await versionOf(user.id);
    expect(await loadSessionState(user.id, version, randomUUID())).not.toBeNull();
    expect(await changePassword(user.id, "wrong password here", "another good password")).toBe(false);
    expect(await changePassword(user.id, PASSWORD, "another good password")).toBe(true);
    expect(await loadSessionState(user.id, version, randomUUID())).toBeNull();
  });
});

describe("login limits", () => {
  it("blocks the right password after 5 failures for one account", async () => {
    await givePassword(user.id);
    // At once, so this also proves parallel guesses are counted.
    await Promise.all(Array.from({ length: 5 }, () => loginWithPassword(user.email, "wrong password here", null)));
    expect(await loginWithPassword(user.email, PASSWORD, null)).toBeNull();
    await owner.query("UPDATE app_auth.login_attempts SET attempted_at = now() - interval '16 minutes' WHERE identifier = $1", [user.email]);
    expect(await loginWithPassword(user.email, PASSWORD, null)).toBe(user.id);
  });

  it("blocks one address after 20 failures across accounts", async () => {
    await givePassword(user.id);
    await owner.query(
      `INSERT INTO app_auth.login_attempts (attempt_type, identifier, ip_address, succeeded)
       SELECT 'login', 'x' || n || '@test.local', '203.0.113.9', false FROM generate_series(1, 20) AS n`,
    );
    expect(await loginWithPassword(user.email, PASSWORD, "203.0.113.9")).toBeNull();
    expect(await loginWithPassword(user.email, PASSWORD, "203.0.113.10")).toBe(user.id);
  });

  it("refuses deactivated accounts and accounts without a password", async () => {
    expect(await loginWithPassword(user.email, "", null)).toBeNull();
    await givePassword(user.id);
    await owner.query("UPDATE public.profiles SET is_active = false, deactivated_at = now() WHERE id = $1", [user.id]);
    expect(await loginWithPassword(user.email, PASSWORD, null)).toBeNull();
    expect(await startPasswordReset(user.email, null)).toBeNull();
  });
});

describe("Google login", () => {
  it("links a verified matching email once, then follows the Google id", async () => {
    const google = { sub: randomUUID(), email: user.email, emailVerified: true };
    expect(await loginWithGoogle({ ...google, emailVerified: false })).toBeNull();
    expect(await loginWithGoogle(google)).toBe(user.id);
    expect(await loginWithGoogle({ ...google, email: "changed@example.com" })).toBe(user.id);
    // Another Google account cannot take over a linked profile.
    expect(await loginWithGoogle({ ...google, sub: randomUUID() })).toBeNull();
  });

  it("never creates an account and refuses deactivated ones", async () => {
    const before = (await owner.query("SELECT count(*) FROM public.profiles")).rows[0].count;
    expect(await loginWithGoogle({ sub: randomUUID(), email: "stranger@example.com", emailVerified: true })).toBeNull();
    expect((await owner.query("SELECT count(*) FROM public.profiles")).rows[0].count).toBe(before);
    await owner.query("UPDATE public.profiles SET is_active = false, deactivated_at = now() WHERE id = $1", [user.id]);
    expect(await loginWithGoogle({ sub: randomUUID(), email: user.email, emailVerified: true })).toBeNull();
  });
});

describe("two-step login", () => {
  const now = () => Math.floor(Date.now() / 30_000);

  it("is required for Super Admins, and each code and recovery code works once", async () => {
    const admin = await createStaff("super_admin");
    const [first, second] = [randomUUID(), randomUUID()];
    const state = async (sid: string) => mfaState((await loadSessionState(admin.id, await versionOf(admin.id), sid))!);
    expect(await state(first)).toBe("enrol");

    const secret = (await getEnrolmentSecret(admin.id))!;
    expect(await getEnrolmentSecret(admin.id)).toBe(secret);
    expect(await confirmMfaEnrolment(admin.id, first, "000000x")).toBeNull();
    const step = now();
    const codes = (await confirmMfaEnrolment(admin.id, first, totpAt(secret, step)))!;
    expect(codes).toHaveLength(10);
    expect(await state(first)).toBe("ok");
    expect(await state(second)).toBe("verify");
    // The secret is not handed out again after it is confirmed.
    expect(await getEnrolmentSecret(admin.id)).toBeNull();

    expect(await verifyMfa(admin.id, second, totpAt(secret, step))).toBe(false);
    expect(await verifyMfa(admin.id, second, totpAt(secret, step + 1))).toBe(true);
    expect(await state(second)).toBe("ok");
    expect(await verifyMfa(admin.id, randomUUID(), codes[0]!.toLowerCase())).toBe(true);
    expect(await verifyMfa(admin.id, randomUUID(), codes[0]!)).toBe(false);

    await resetMfa(admin.id, admin.id);
    expect(await state(first)).toBe("enrol");
    const stored = JSON.stringify((await owner.query("SELECT * FROM app_auth.mfa_factors")).rows);
    expect(stored).not.toContain(secret);
  });
});

describe("database roles", () => {
  it("gives the website login no rights of its own", async () => {
    const login = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await login.connect();
    await expect(login.query("SELECT * FROM public.students")).rejects.toThrow(/permission denied/);
    await expect(login.query("SELECT * FROM app_auth.credentials")).rejects.toThrow(/permission denied/);
    await expect(login.query("SET ROLE postgres")).rejects.toThrow(/permission denied/);
    await login.end();
  });

  it("keeps each role to its own job", async () => {
    await expect(withAppUser({ userId: user.id, role: "app_staff" }, (db) => db.query("SELECT * FROM app_auth.credentials"))).rejects.toThrow(/permission denied/);
    await expect(withAuthService((db) => db.query("SELECT * FROM public.students"))).rejects.toThrow(/permission denied/);
    await expect(withJobs((db) => db.query("SELECT * FROM public.profiles"))).rejects.toThrow(/permission denied/);
  });
});
