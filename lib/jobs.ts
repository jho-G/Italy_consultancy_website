import { withJobs } from "@/lib/db";
import { sendQueuedEmails } from "@/lib/email";
import { getStorageEnv } from "@/lib/env";
import { removeFiles } from "@/lib/storage";

/** Safe to run more than once a day: tasks and reminders are deduplicated (FR-046). */
export async function runDailyJobs() {
  const tasks = await withJobs(async (db) =>
    (await db.query<{ result: Record<string, number> }>("SELECT app_private.run_daily_jobs() AS result")).rows[0]!.result,
  );
  const bucket = getStorageEnv().SUPABASE_STORAGE_BUCKET;
  const orphans = await withJobs(async (db) =>
    (await db.query<{ path: string }>("SELECT app_private.orphaned_storage_objects($1) AS path", [bucket])).rows.map(({ path }) => path),
  );
  await removeFiles(bucket, orphans);
  const emails = await sendQueuedEmails(100);
  return { ...tasks, orphans_removed: orphans.length, emails_sent: emails.sent, emails_failed: emails.failed };
}
