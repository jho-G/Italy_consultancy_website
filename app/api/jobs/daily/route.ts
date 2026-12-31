import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/auth/crypto";
import { getJobsEnv } from "@/lib/env";
import { runDailyJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** Called once a day by a scheduler that knows CRON_SECRET. */
export async function POST(request: Request) {
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${getJobsEnv().CRON_SECRET}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runDailyJobs());
  } catch (error) {
    console.error("[jobs]", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
