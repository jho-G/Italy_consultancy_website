// Creates the first Super Admin and prints the link for setting a password.
// Run it once per environment, with the database owner's connection string:
//   ADMIN_DATABASE_URL=... NEXTAUTH_URL=... node scripts/create-super-admin.mjs person@example.com "Full Name"
// Running it again for the same person prints a new link.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const [email = "", ...nameParts] = process.argv.slice(2);
const address = email.trim().toLowerCase();
const fullName = nameParts.join(" ").trim();
const { ADMIN_DATABASE_URL, NEXTAUTH_URL = "http://localhost:3000" } = process.env;

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || !fullName) {
  console.error('Usage: node scripts/create-super-admin.mjs person@example.com "Full Name"');
  process.exit(1);
}
if (!ADMIN_DATABASE_URL) {
  console.error("Set ADMIN_DATABASE_URL to the database owner's connection string. The website's own login cannot do this.");
  process.exit(1);
}

const db = new pg.Client({ connectionString: ADMIN_DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");
  const existing = await db.query(
    `SELECT p.id, p.is_active, EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
       WHERE ur.user_id = p.id AND r.key = 'super_admin') AS is_admin
     FROM public.profiles p WHERE p.email = $1`,
    [address],
  );
  let id = existing.rows[0]?.id;
  if (id && !(existing.rows[0].is_admin && existing.rows[0].is_active)) {
    throw new Error("This email belongs to an account that is not an active Super Admin. Change its role in the portal instead.");
  }
  if (!id) {
    ({ rows: [{ id }] } = await db.query("INSERT INTO public.profiles (email, full_name, kind) VALUES ($1, $2, 'staff') RETURNING id", [address, fullName]));
    await db.query("INSERT INTO public.user_roles (user_id, role_id) SELECT $1, id FROM public.roles WHERE key = 'super_admin'", [id]);
  }
  const token = randomBytes(32).toString("base64url");
  await db.query("UPDATE app_auth.auth_tokens SET invalidated_at = now() WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL", [id]);
  await db.query(
    "INSERT INTO app_auth.auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, 'invite', $2, now() + interval '72 hours')",
    [id, createHash("sha256").update(token).digest("hex")],
  );
  await db.query("COMMIT");
  console.log(`Super Admin ready. Open this link within 72 hours to set a password:\n${NEXTAUTH_URL.replace(/\/$/, "")}/en/set-password?token=${token}`);
} catch (error) {
  await db.query("ROLLBACK").catch(() => {});
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
