import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as statuses from "@/lib/statuses";
import en from "@/messages/portal/en.json";

const owner = new pg.Client({ connectionString: "postgresql://postgres:postgres@127.0.0.1:54332/yg_test_integration" });
beforeAll(() => owner.connect());
afterAll(() => owner.end());

/** Reads the allowed values of a column from its CHECK constraint. */
async function allowed(table: string, column: string): Promise<string[]> {
  const { rows } = await owner.query(
    `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid = $1::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%' || $2 || ' = ANY%' AND array_length(conkey, 1) = 1`,
    [`public.${table}`, column],
  );
  return [...(rows[0]?.definition as string ?? "").matchAll(/'([a-z_]+)'::text/g)].map((match) => match[1]!).sort();
}

it.each([
  ["applications", "status", statuses.APPLICATION_STATUSES],
  ["scholarship_cases", "status", statuses.SCHOLARSHIP_STATUSES],
  ["pre_enrolments", "status", statuses.PRE_ENROLMENT_STATUSES],
  ["visa_appointments", "status", statuses.APPOINTMENT_STATUSES],
  ["arrival_checklist_items", "status", statuses.ARRIVAL_STATUSES],
  ["tasks", "status", statuses.TASK_STATUSES],
  ["tasks", "priority", statuses.PRIORITIES],
  ["application_files", "file_kind", statuses.LETTER_KINDS],
])("%s.%s lists the same values as the database", async (table, column, list) => {
  expect([...list].sort()).toEqual(await allowed(table, column));
});

it("has text for every role, permission, document, step and status in the database", async () => {
  const keys = async (sql: string) => (await owner.query<{ key: string }>(sql)).rows.map(({ key }) => key);
  const missing = (group: object, wanted: string[]) => wanted.filter((key) => !(key in group));
  expect(missing(en.roles, await keys("SELECT key FROM public.roles"))).toEqual([]);
  expect(missing(en.permissions, (await keys("SELECT key FROM public.permissions")).map((key) => key.replace(".", "_")))).toEqual([]);
  expect(missing(en.documentTypes, await keys("SELECT key FROM public.document_types"))).toEqual([]);
  expect(missing(en.steps, await keys("SELECT step_key AS key FROM public.credential_step_templates"))).toEqual([]);
  const columns = await owner.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name) WHERE table_schema = 'public' AND column_name = 'status' AND table_type = 'BASE TABLE' AND table_name <> 'email_outbox'",
  );
  for (const { table_name } of columns.rows) expect(missing(en.status, await allowed(table_name, "status")), table_name).toEqual([]);
});
