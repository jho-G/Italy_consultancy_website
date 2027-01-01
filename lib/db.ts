import { Client, Pool, types, type ClientBase } from "pg";
import { z } from "zod";
import { getDatabaseEnv } from "@/lib/env";

if (typeof window !== "undefined") {
  throw new Error("lib/db.ts is server-only and must not be imported in client code.");
}

const globalForDb = globalThis as typeof globalThis & { __ygDbPool?: Pool };

export type AppDbRole = "app_staff" | "app_student";

const appRoleSchema = z.enum(["app_staff", "app_student"]);
const uuidSchema = z.uuid();

// Keep SQL dates as "YYYY-MM-DD" text. The driver's default turns them into
// local midnight, which can move them to another day.
types.setTypeParser(types.builtins.DATE, (value) => value);

/** Shared pool for Node. Workers cannot share sockets between requests. */
function getDbPool(): Pool {
  if (!globalForDb.__ygDbPool) {
    const pool = new Pool({
      connectionString: getDatabaseEnv().DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 3_000,
    });
    // Without a listener, an idle connection that drops would crash the process.
    pool.on("error", (error) => console.error("[db] idle connection failed:", error.message));
    globalForDb.__ygDbPool = pool;
  }
  return globalForDb.__ygDbPool;
}

const isWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

async function workersConnectionString(): Promise<string> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const env = getCloudflareContext().env as { HYPERDRIVE?: { connectionString: string } };
  return env.HYPERDRIVE?.connectionString ?? getDatabaseEnv().DATABASE_URL;
}

async function openClient(): Promise<{ client: ClientBase; close: (broken: boolean) => Promise<void> }> {
  if (isWorkers) {
    const client = new Client({ connectionString: await workersConnectionString(), connectionTimeoutMillis: 3_000 });
    let closing = false;
    // A Workers socket also reports an error when it closes. Without a listener that becomes an unhandled rejection.
    client.on("error", (error) => {
      if (!closing) console.error("[db] connection failed:", error.message);
    });
    await client.connect();
    return {
      client,
      close: async () => {
        closing = true;
        await client.end().catch(() => {});
      },
    };
  }
  const client = await getDbPool().connect();
  // A broken connection is destroyed instead of going back to the pool.
  return { client, close: async (broken) => client.release(broken) };
}

/** `role` goes into SQL as text, so callers may only pass the constants below. */
async function inTransaction<T>(
  role: AppDbRole | "app_auth_service" | "app_jobs",
  userId: string | null,
  fn: (client: ClientBase) => Promise<T>,
): Promise<T> {
  const { client, close } = await openClient();
  let broken = false;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL ROLE ${role}`);
    if (userId) await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await fn(client);
    // If fn swallowed a query error, PostgreSQL answers COMMIT with ROLLBACK.
    const { command } = await client.query("COMMIT");
    if (command !== "COMMIT") {
      throw new Error("Transaction was rolled back because a query inside it failed.");
    }
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    await close(broken);
  }
}

/**
 * Runs a callback inside a transaction scoped to a restricted PostgreSQL role
 * and transaction-local `app.user_id` so RLS policies always know the caller
 * (SRS v2.2 NFR-016).
 */
export async function withAppUser<T>(
  options: { userId: string; role: AppDbRole },
  fn: (client: ClientBase) => Promise<T>,
): Promise<T> {
  return inTransaction(appRoleSchema.parse(options.role), uuidSchema.parse(options.userId), fn);
}

/** Login, tokens and MFA only. Never use it to serve portal data. */
export const withAuthService = <T>(fn: (client: ClientBase) => Promise<T>) => inTransaction("app_auth_service", null, fn);

/** Scheduled jobs and the email queue. This role can only call job functions. */
export const withJobs = <T>(fn: (client: ClientBase) => Promise<T>) => inTransaction("app_jobs", null, fn);

/** Checks that the database answers, using the same connection path as requests. */
export async function checkDatabaseConnection(): Promise<void> {
  const { client, close } = await openClient();
  let broken = true;
  try {
    await client.query("SELECT 1");
    broken = false;
  } finally {
    await close(broken);
  }
}
