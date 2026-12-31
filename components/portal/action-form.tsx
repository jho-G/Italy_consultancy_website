"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { buttonStyle, type ButtonVariant } from "@/components/ui/button";
import type { ActionResult, FormAction } from "@/lib/actions";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "url" | "number" | "password" | "date" | "datetime-local" | "textarea" | "select" | "checkbox" | "file" | "group";
  options?: { value: string; label: string }[];
  required?: boolean;
  defaultValue?: string | null;
  /** Ticked boxes, for `checkbox` ("on") and `group`. */
  checked?: string[];
  hint?: string;
  accept?: string;
  autoComplete?: string;
  minLength?: number;
}

interface ActionFormProps {
  action: FormAction;
  fields?: Field[];
  /** Values sent with the form. The server checks them like any other input. */
  hidden?: Record<string, string>;
  submit: string;
  variant?: ButtonVariant;
  /** Asks first, in a dialog, before a sensitive action (NFR-012). */
  confirm?: string;
  resetOnSuccess?: boolean;
  inline?: boolean;
}

const inputStyle = "min-h-11 w-full rounded-lg border border-input bg-white px-3 py-2 aria-invalid:border-destructive";

/** One form for the whole portal: browser checks, then the Server Action's answer. */
export function ActionForm({ action, fields = [], hidden = {}, submit, variant, confirm, resetOnSuccess, inline }: ActionFormProps) {
  const t = useTranslations("portal") as unknown as (key: string) => string;
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<ActionResult>();
  const [pending, startTransition] = useTransition();
  const { register, handleSubmit, formState: { errors }, reset } = useForm<Record<string, unknown>>();

  const send = () =>
    startTransition(async () => {
      const answer = await action(new FormData(formRef.current!)).catch((): ActionResult => ({ ok: false, error: "unexpected" }));
      setResult(answer);
      if (!answer.ok) return;
      if (resetOnSuccess) {
        reset();
        formRef.current?.reset();
      }
      if (answer.redirectTo) router.push(`/${locale}${answer.redirectTo}`);
    });
  const onValid = () => (confirm ? dialogRef.current?.showModal() : send());

  const problemOf = (name: string) => {
    if (errors[name]) return t(errors[name].type === "minLength" ? "errors.too_short" : "errors.required");
    const key = result?.ok === false ? result.fields?.[name.replace("[]", "")] : undefined;
    return key && t(`errors.${key}`);
  };

  return (
    // "post" keeps passwords out of the address if someone submits before the page's code has loaded.
    <form ref={formRef} method="post" onSubmit={(event) => void handleSubmit(onValid)(event)} noValidate className={inline ? "inline-block" : "grid gap-4"}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {fields.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => {
            const { name, label, type = "text", options = [], required, defaultValue, checked = [], hint, accept, autoComplete, minLength } = field;
            const inputId = `${id}-${name}`;
            const problem = problemOf(name);
            const describedBy = [hint && `${inputId}-hint`, problem && `${inputId}-error`].filter(Boolean).join(" ") || undefined;
            const common = {
              id: inputId, "aria-invalid": problem ? true : undefined, "aria-describedby": describedBy,
              ...(type === "group" ? {} : register(name, { required, minLength })),
            };
            const notes = (
              <>
                {hint && <span id={`${inputId}-hint`} className="block pt-1 body-6 text-muted">{hint}</span>}
                {problem && <span id={`${inputId}-error`} className="block pt-1 body-6 text-destructive">{problem}</span>}
              </>
            );
            if (type === "group") {
              return (
                <fieldset key={name} className="sm:col-span-2">
                  <legend className="pb-1 title-4">{label}</legend>
                  <div className="grid gap-x-4 sm:grid-cols-2">
                    {options.map((option) => (
                      <label key={option.value} className="flex min-h-11 items-center gap-3">
                        <input type="checkbox" name={name} value={option.value} defaultChecked={checked.includes(option.value)} className="size-5 shrink-0 accent-brand" />
                        {option.label}
                      </label>
                    ))}
                  </div>
                  {notes}
                </fieldset>
              );
            }
            if (type === "checkbox") {
              return (
                <div key={name}>
                  <label className="flex min-h-11 items-center gap-3">
                    <input type="checkbox" value="on" defaultChecked={checked.includes("on")} className="size-5 shrink-0 accent-brand" {...common} />
                    {label}
                  </label>
                  {notes}
                </div>
              );
            }
            return (
              <div key={name} className={type === "textarea" ? "sm:col-span-2" : undefined}>
                <label htmlFor={inputId} className="block pb-1 title-4">
                  {label}{!required && <span className="text-muted"> ({t("common.optional")})</span>}
                </label>
                {type === "textarea" ? (
                  <textarea rows={3} defaultValue={defaultValue ?? ""} className={inputStyle} {...common} />
                ) : type === "select" ? (
                  <select defaultValue={defaultValue ?? ""} className={inputStyle} {...common}>
                    {!(required && defaultValue) && <option value="">{t("common.choose")}</option>}
                    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : (
                  <input
                    type={type} accept={accept} autoComplete={autoComplete} className={inputStyle}
                    defaultValue={type === "file" ? undefined : (defaultValue ?? "")} {...common}
                  />
                )}
                {notes}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={buttonStyle({ variant })}>{pending ? t("common.saving") : submit}</button>
        <p role="status" className={result?.ok === false ? "text-destructive" : "text-verde"}>
          {!pending && result && (result.ok ? t(`messages.${result.message ?? "saved"}`) : t(`errors.${result.error}`))}
        </p>
      </div>
      {result?.ok && result.codes && (
        <div className="rounded-xl bg-surface p-4">
          <p className="title-3">{t("mfa.codesTitle")}</p>
          <p className="pt-1 text-muted">{t("mfa.codesBody")}</p>
          <ul className="grid gap-1 pt-3 font-mono sm:grid-cols-2">{result.codes.map((code) => <li key={code}>{code}</li>)}</ul>
          <a href={`/${locale}/staff`} className={`${buttonStyle()} mt-4`}>{t("mfa.codesDone")}</a>
        </div>
      )}
      {confirm && (
        <dialog ref={dialogRef} aria-labelledby={`${id}-confirm`} className="m-auto max-w-md rounded-2xl p-6 backdrop:bg-ink/50">
          <p id={`${id}-confirm`} className="title-1">{confirm}</p>
          <div className="flex justify-end gap-2 pt-6">
            <button type="button" className={buttonStyle({ variant: "secondary" })} onClick={() => dialogRef.current?.close()}>{t("common.cancel")}</button>
            <button type="button" className={buttonStyle({ variant })} onClick={() => { dialogRef.current?.close(); send(); }}>{submit}</button>
          </div>
        </dialog>
      )}
    </form>
  );
}
