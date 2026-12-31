import type { ClientBase } from "pg";
import { mustChange } from "@/lib/actions";

type Values = Record<string, unknown>;

// Table and column names always come from our own code, never from input.
const quote = (name: string) => {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Unexpected SQL name: ${name}`);
  return `"${name}"`;
};

/** Generates the id here, because RETURNING needs read access some roles lack. */
export async function insertRow(db: ClientBase, table: string, values: Values): Promise<string> {
  const row: Values = { id: crypto.randomUUID(), ...values };
  const columns = Object.keys(row);
  await db.query(
    `INSERT INTO public.${quote(table)} (${columns.map(quote).join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  );
  return row.id as string;
}

/** Fails if RLS hides the row or it does not exist. */
export async function updateRow(db: ClientBase, table: string, id: string, values: Values, key = "id"): Promise<void> {
  const columns = Object.keys(values);
  mustChange(await db.query(
    `UPDATE public.${quote(table)} SET ${columns.map((name, i) => `${quote(name)} = $${i + 2}`).join(", ")} WHERE ${quote(key)} = $1`,
    [id, ...Object.values(values)],
  ));
}

/** Inserts without an id, updates with one. */
export async function saveRow(db: ClientBase, table: string, id: string | undefined, values: Values): Promise<string> {
  if (!id) return insertRow(db, table, values);
  await updateRow(db, table, id, values);
  return id;
}
