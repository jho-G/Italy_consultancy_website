import type { ClientBase, QueryResult } from "pg";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { logAccessDenied } from "@/lib/auth/accounts";
import { asUser, can, getReadySession, type AppSession } from "@/lib/auth/session";
import { sendQueuedEmails } from "@/lib/email";
import { FileError } from "@/lib/files";
import { removeFiles, storeFile, type StoredFile } from "@/lib/storage";

export type ActionResult =
  | { ok: true; message?: string; redirectTo?: string; codes?: string[] }
  | { ok: false; error: string; fields?: Record<string, string> };
export type FormAction = (formData: FormData) => Promise<ActionResult>;

/** An expected refusal. `key` is a message under `portal.errors`. */
export class ActionError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

// Shared field rules. Empty inputs arrive as undefined (see readForm).
export const f = {
  id: z.uuid(),
  text: (max = 200) => z.string().trim().min(1).max(max),
  optional: (max = 2000) => z.string().trim().max(max).optional().transform((value) => value || null),
  date: z.iso.date().optional().transform((value) => value ?? null),
  url: z.url({ protocol: /^https?$/ }).max(500).optional().transform((value) => value ?? null),
  optionalId: z.uuid().optional().transform((value) => value ?? null),
  checkbox: z.literal("on").optional().transform((value) => value === "on"),
  file: z.instanceof(File).optional(),
  password: z.string().min(12).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  /** `datetime-local` has no zone. All appointment times are Addis Ababa time. */
  dateTime: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).optional().transform((value) => (value ? `${value}:00+03:00` : null)),
};

/** Names ending in "[]" become arrays. Blank text and empty file inputs are left out. */
export function readForm(formData: FormData): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of new Set(formData.keys())) {
    if (key.startsWith("$ACTION")) continue;
    const values = formData.getAll(key).filter((value) => (value instanceof File ? value.size > 0 : value.trim() !== ""));
    if (key.endsWith("[]")) result[key.slice(0, -2)] = values;
    else if (values[0] !== undefined) result[key] = values[0];
  }
  return result;
}

const RULE_MESSAGES: [RegExp, string][] = [
  [/requires an accepted application/, "needs_accepted"],
  [/without a validated or completed/, "needs_validated"],
  [/active pre-enrolment/, "has_pre_enrolment"],
  [/embassy appointment depends/, "has_appointment"],
  [/cannot be reopened/, "needs_accepted"],
  [/at least one assigned employee/, "needs_assignee"],
  [/Cannot upload to a document item/, "document_locked"],
  [/Only the current under_review version/, "review_outdated"],
  [/case is not active/, "case_not_active"],
];

/** Turns known database refusals into messages people can act on. */
export function errorKey(error: unknown): string | null {
  if (error instanceof ActionError) return error.key;
  if (error instanceof FileError) return error.problem;
  const { code, message = "" } = (error ?? {}) as { code?: string; message?: string };
  if (code === "42501") return "forbidden";
  if (code === "23505") return "duplicate";
  if (code === "23514" || code === "23503") return RULE_MESSAGES.find(([pattern]) => pattern.test(message))?.[1] ?? "rule";
  return null;
}

/** RLS hides rows instead of failing, so an update that matched nothing was refused. */
export function mustChange(result: QueryResult): void {
  if (!result.rowCount) throw new ActionError("forbidden");
}

export interface ActionContext<T> {
  db: ClientBase;
  session: AppSession;
  input: T;
  /** Stores a file and removes it again if the action fails later. */
  store: (file: File | undefined, format: "pdf" | "image", folder: string) => Promise<StoredFile>;
}
type Handler<T> = (context: ActionContext<T>) => Promise<{ redirectTo?: string; message?: string } | void>;

async function runAction<S extends z.ZodType>(
  session: AppSession | null, permissions: string[], schema: S, formData: FormData, handler: Handler<z.output<S>>,
): Promise<ActionResult> {
  if (!session) return { ok: false, error: "signed_out" };
  if (permissions.length > 0 && !can(session, ...permissions)) {
    await logAccessDenied(session.id, { needed: permissions });
    return { ok: false, error: "forbidden" };
  }
  const parsed = schema.safeParse(readForm(formData));
  if (!parsed.success) {
    const fields = Object.fromEntries(
      parsed.error.issues.map((issue) => [String(issue.path[0] ?? ""), issue.code === "too_big" ? "too_long" : "invalid"]),
    );
    return { ok: false, error: "check_fields", fields };
  }

  const stored: StoredFile[] = [];
  const store: ActionContext<unknown>["store"] = async (...args) => {
    const file = await storeFile(...args);
    stored.push(file);
    return file;
  };
  try {
    const result = await asUser(session, (db) => handler({ db, session, input: parsed.data, store }));
    revalidatePath("/", "layout");
    // Runs after the response, so nobody waits for the email provider.
    after(() => sendQueuedEmails().catch((error) => console.error("[email]", error)));
    return { ok: true, ...result };
  } catch (error) {
    for (const file of stored) {
      // The daily clean-up removes it if this fails.
      await removeFiles(file.bucket, [file.path]).catch(() => {});
    }
    const key = errorKey(error);
    if (key === "forbidden") await logAccessDenied(session.id, { needed: permissions });
    if (!key) console.error("[action]", error);
    return { ok: false, error: key ?? "unexpected" };
  }
}

/** Checks login, MFA, permission and input, then runs `handler` as that person. */
export async function staffAction<S extends z.ZodType>(
  permissions: string | string[], schema: S, formData: FormData, handler: Handler<z.output<S>>,
) {
  return runAction(await getReadySession("staff"), [permissions].flat(), schema, formData, handler);
}

export async function studentAction<S extends z.ZodType>(schema: S, formData: FormData, handler: Handler<z.output<S>>) {
  return runAction(await getReadySession("student"), [], schema, formData, handler);
}
