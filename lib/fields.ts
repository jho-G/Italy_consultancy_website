import type { Field } from "@/components/portal/action-form";
import type { T } from "@/lib/portal";

/** Builds form fields whose label is `fields.<name>`, filled from `row` when given. */
export function fieldBuilder(t: T, row?: object | null) {
  const values = (row ?? {}) as Record<string, unknown>;
  return (name: string, type: Field["type"] = "text", extra: Partial<Field> = {}): Field => {
    const value = values[name];
    return {
      name, type, label: t(`fields.${name}`),
      ...(type === "checkbox" ? { checked: value === true ? ["on"] : [] } : { defaultValue: value === null || value === undefined ? undefined : String(value) }),
      ...extra,
    };
  };
}

export const options = (t: T, group: string, keys: readonly string[]) => keys.map((value) => ({ value, label: t(`${group}.${value}`) }));
export const LANGUAGES = [{ value: "en", label: "English" }, { value: "am", label: "አማርኛ" }];
