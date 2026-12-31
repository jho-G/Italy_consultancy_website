import { NextResponse, type NextRequest } from "next/server";
import { asUser, getReadySession } from "@/lib/auth/session";
import { isUuid } from "@/lib/portal";
import { signedUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Checks access in the database, records staff downloads, then redirects to a 5-minute link. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const session = (await getReadySession("staff")) ?? (await getReadySession("student"));
  // One answer for "missing" and "not yours", so ids cannot be probed.
  const refused = () => new NextResponse("Not found", { status: 404 });
  if (!session || !isUuid(id)) return refused();
  const { rows } = await asUser(session, (db) =>
    db.query<{ bucket: string; path: string; filename: string }>("SELECT * FROM app_private.resolve_file($1, $2)", [kind, id]),
  );
  const file = rows[0];
  if (!file) return refused();
  const url = await signedUrl(file.bucket, file.path, file.filename, request.nextUrl.searchParams.has("download"));
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
