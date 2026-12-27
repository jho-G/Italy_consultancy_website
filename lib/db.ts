import { Client, Pool } from "pg";
import { getDatabaseEnv } from "@/lib/env";

if (typeof window !== "undefined") {
  throw new Error("lib/db.ts is server-only and must not be imported in client code.");
}

const globalForDb = globalThis as typeof globalThis & { __ygDbPool?: Pool };

/**
 * Returns a shared pool for local Node development.
 * Pass `connectionString` explicitly when running on Cloudflare Workers with Hyperdrive.
 * Phase 2 will add a transaction helper enforcing SET LOCAL ROLE + app.user_id (SRS NFR-016).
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
