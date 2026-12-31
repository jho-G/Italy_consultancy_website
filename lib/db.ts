import { Client, Pool, type ClientBase } from "pg";
import { z } from "zod";
import { getDatabaseEnv } from "@/lib/env";

if (typeof window !== "undefined") {
  throw new Error("lib/db.ts is server-only and must not be imported in client code.");
}

const globalForDb = globalThis as typeof globalThis & { __ygDbPool?: Pool };

export type AppDbRole = "app_staff" | "app_student";

const appRoleSchema = z.enum(["app_staff", "app_student"]);
const uuidSchema = z.uuid();

/**
 * Returns a shared pool for local Node development.
 * Pass `connectionString` explicitly when running on Cloudflare Workers with Hyperdrive.
 */
export function getDbPool(connectionString?: string): Pool {
  if (connectionString) {
    return new Pool({ connectionString, max: 5, connectionTimeoutMillis: 3_000 });
  }
  if (!globalForDb.__ygDbPool) {
    globalForDb.__ygDbPool = new Pool({
      connectionString: getDatabaseEnv().DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 3_000,
    });
  }
  return globalForDb.__ygDbPool;
}

/**
 * Runs a callback inside a transaction scoped to a restricted PostgreSQL role
 * and transaction-local `app.user_id` so RLS policies always know the caller
 * (SRS v2.2 NFR-016).
 */
export async function withAppUser<T>(
  options: { userId: string; role: AppDbRole; connectionString?: string },
  fn: (client: ClientBase) => Promise<T>,
): Promise<T> {
  const userId = uuidSchema.parse(options.userId);
  const role = appRoleSchema.parse(options.role);

  let client: ClientBase;
  let cleanup: (broken: boolean) => Promise<void>;

  if (options.connectionString) {
    const standalone = new Client({
      connectionString: options.connectionString,
      connectionTimeoutMillis: 3_000,
    });
    await standalone.connect();
    client = standalone;
    cleanup = () => standalone.end().catch(() => {});
  } else {
    const pooled = await getDbPool().connect();
    client = pooled;
    // A broken connection is destroyed instead of going back to the pool.
    cleanup = async (broken) => pooled.release(broken);
  }

  let broken = false;
  try {
    await client.query("BEGIN");
    // Role name is strictly validated against the appRoleSchema enum allow-list.
    await client.query(`SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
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
    await cleanup(broken);
  }
}

/** Opens a short-lived connection, runs `SELECT 1`, and always closes cleanly. */
export async function checkDatabaseConnection(connectionString?: string): Promise<void> {
  const targetUrl = connectionString ?? getDatabaseEnv().DATABASE_URL;
  const client = new Client({ connectionString: targetUrl, connectionTimeoutMillis: 3_000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
  } finally {
    await client.end().catch(() => {});
  }
}
