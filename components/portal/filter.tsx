import { buttonStyle } from "@/components/ui/button";
import type { T } from "@/lib/portal";

interface FilterField {
  name: string;
  label: string;
  value?: string;
  options?: { value: string; label: string }[];
}

/** A plain GET form, so filters live in the address and work without JavaScript. */
export function Filter({ t, fields }: { t: T; fields: FilterField[] }) {
  const style = "min-h-11 w-full rounded-lg border border-input bg-white px-3 py-2";
  return (
    <form className="flex flex-wrap items-end gap-3 pb-4">
      {fields.map(({ name, label, value, options }) => (
        <label key={name} className="min-w-40 flex-1 title-4">
          <span className="block pb-1">{label}</span>
          {options ? (
            <select name={name} defaultValue={value ?? ""} className={style}>
              <option value="">{t("common.all")}</option>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          ) : <input name={name} defaultValue={value} className={style} />}
        </label>
      ))}
      <button type="submit" className={buttonStyle({ variant: "secondary" })}>{t("common.filter")}</button>
    </form>
  );
}
