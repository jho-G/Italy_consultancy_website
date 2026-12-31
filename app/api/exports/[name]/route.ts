import { NextResponse } from "next/server";
import { asUser, can, getReadySession } from "@/lib/auth/session";
import { logAccessDenied } from "@/lib/auth/accounts";
import { toCsv } from "@/lib/csv";
import { exportNames, runExport } from "@/lib/queries/admin";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const requested = (await params).name;
  const session = await getReadySession("staff");
  if (!session) return new NextResponse("Sign in first", { status: 401 });
  if (!can(session, "exports.run")) {
    await logAccessDenied(session.id, { export: requested });
    return new NextResponse("Not allowed", { status: 403 });
  }
  const name = exportNames.find((item) => item === requested);
  if (!name) return new NextResponse("Not found", { status: 404 });
  const rows = await asUser(session, async (db) => {
    await db.query("SELECT app_private.log_audit_event('export', $1)", [name]);
    return runExport(db, name);
  });
  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
