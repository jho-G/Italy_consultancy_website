import { NextResponse } from "next/server";
import { checkDatabaseConnection } from "@/lib/db";

export const dynamic = "force-dynamic";

// The endpoint is public, so repeated calls reuse the last answer instead of
// opening a database connection each time.
const REUSE_MS = 10_000;
let last: { at: number; ok: boolean } | undefined;

export async function GET() {
  if (!last || Date.now() - last.at > REUSE_MS) {
    try {
      await checkDatabaseConnection();
      last = { at: Date.now(), ok: true };
    } catch (error) {
      console.error("[health] database check failed:", error instanceof Error ? error.message : error);
      last = { at: Date.now(), ok: false };
    }
  }
  return NextResponse.json(last.ok ? { status: "ok", db: "ok" } : { status: "error", db: "unavailable" }, {
    status: last.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
