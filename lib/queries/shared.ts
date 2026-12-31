import type { ClientBase, QueryResultRow } from "pg";
import type { AppSession } from "@/lib/auth/session";

export async function all<Row extends QueryResultRow>(db: ClientBase, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await db.query<Row>(sql, params)).rows;
}

export async function one<Row extends QueryResultRow>(db: ClientBase, sql: string, params: unknown[] = []): Promise<Row | null> {
  return (await db.query<Row>(sql, params)).rows[0] ?? null;
}

const source = (session: AppSession) =>
  session.kind === "staff"
    ? "(SELECT id, event_key, params, read_at, created_at FROM public.notifications)"
    : "(SELECT notification_id AS id, event_key, params, read_at, created_at FROM app_private.student_visible_notifications())";

export async function unreadCount(db: ClientBase, session: AppSession): Promise<number> {
  return (await one<{ count: number }>(db, `SELECT count(*)::int AS count FROM ${source(session)} AS n WHERE read_at IS NULL`))!.count;
}

export interface NotificationRow {
  id: string;
  event_key: string;
  params: { document_id?: string; application_id?: string; student_id?: string; task_id?: string };
  read_at: Date | null;
  created_at: Date;
}

export const listNotifications = (db: ClientBase, session: AppSession, limit = 50) =>
  all<NotificationRow>(db, `SELECT * FROM ${source(session)} AS n ORDER BY created_at DESC LIMIT $1`, [limit]);
