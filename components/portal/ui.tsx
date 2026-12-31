import Link from "next/link";
import type { ReactNode } from "react";
import { buttonStyle } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PAGE_SIZE, type T } from "@/lib/portal";

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="min-w-0">
        <h1 className="heading-4 break-words">{title}</h1>
        {description && <p className="pt-1 text-muted">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4 md:p-6", className)}>
      {title && <h2 className="pb-4 heading-6">{title}</h2>}
      {children}
    </section>
  );
}

const TONES = {
  good: "bg-verde/10 text-verde",
  bad: "bg-rosso/10 text-rosso",
  busy: "bg-sky/40 text-brand-deep",
  quiet: "bg-surface text-muted",
};
const STATUS_TONES: Record<string, keyof typeof TONES> = {
  approved: "good", accepted: "good", completed: "good", done: "good", validated: "good", eligible: "good", released: "good",
  obtained: "good", attended: "good", active: "good", succeeded: "good",
  rejected: "bad", ineligible: "bad", blocked: "bad", failed: "bad", cancelled: "bad", urgent: "bad", deactivated: "bad",
  missing: "bad", additional_information_requested: "bad", further_action_required: "bad",
  under_review: "busy", processing: "busy", submitted: "busy", in_progress: "busy", under_university_review: "busy", high: "busy",
};

/** Always shows the word, never colour alone (NFR-011). */
export function Status({ t, value }: { t: T; value: string }) {
  return (
    <span className={cn("inline-block whitespace-nowrap rounded-full px-3 py-1 caption-4", TONES[STATUS_TONES[value] ?? "quiet"])}>
      {t(`status.${value}`)}
    </span>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl bg-surface p-6 text-center text-muted">{children}</p>
);

export interface Column<Row> {
  label: string;
  cell: (row: Row) => ReactNode;
}

/** A table on wide screens and labelled cards on phones, from one definition. */
export function DataTable<Row extends { id: string }>({ columns, rows, empty }: { columns: Column<Row>[]; rows: Row[]; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <table className="block w-full text-left md:table">
      <thead className="hidden md:table-header-group">
        <tr>
          {columns.map(({ label }, index) => <th key={index} scope="col" className="border-b border-border px-3 py-2 title-4 text-muted">{label}</th>)}
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {rows.map((row) => (
          <tr key={row.id} className="mb-3 block rounded-xl border border-border p-3 md:table-row md:border-0">
            {columns.map(({ label, cell }, index) => (
              <td key={index} className="flex items-start justify-between gap-4 py-1 md:table-cell md:border-b md:border-border md:px-3 md:py-3">
                <span className="shrink-0 title-4 text-muted md:hidden">{label}</span>
                <span className="min-w-0 text-right break-words md:text-left">{cell(row)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="title-4 text-muted">{label}</dt>
          <dd className="break-words">{value || "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, href }: { label: string; value: ReactNode; href?: string }) {
  const body = (
    <>
      <span className="block heading-4">{value}</span>
      <span className="block text-muted">{label}</span>
    </>
  );
  const style = "block rounded-2xl border border-border bg-card p-4 md:p-6";
  return href ? <Link href={href} className={cn(style, "transition hover:border-brand")}>{body}</Link> : <div className={style}>{body}</div>;
}

export function Expand({ label, children, open }: { label: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-xl border border-border" open={open}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-xl px-4 py-2 button-sm text-brand hover:bg-surface [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="pr-2 transition-transform group-open:rotate-90">›</span>
        {label}
      </summary>
      <div className="p-4 pt-2">{children}</div>
    </details>
  );
}

export function Pagination({ t, page, total, href }: { t: T; page: number; total: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages === 1) return null;
  return (
    <nav aria-label={t("common.pages")} className="flex items-center justify-between gap-4 pt-4">
      {page > 1 ? <Link href={href(page - 1)} className={buttonStyle({ variant: "secondary" })}>{t("common.previous")}</Link> : <span />}
      <span className="text-muted">{t("common.pageOf", { page, pages })}</span>
      {page < pages ? <Link href={href(page + 1)} className={buttonStyle({ variant: "secondary" })}>{t("common.next")}</Link> : <span />}
    </nav>
  );
}

export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="inline-flex min-h-11 items-center title-3 text-brand underline underline-offset-4 hover:text-brand-deep md:min-h-0">{children}</Link>
);

/** Plain link on purpose: the route answers with a redirect to a 5-minute file link. */
export function FileLink({ kind, id, children, download }: { kind: string; id: string; children: ReactNode; download?: boolean }) {
  return (
    <a href={`/api/files/${kind}/${id}${download ? "?download=1" : ""}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center title-3 break-all text-brand underline underline-offset-4 hover:text-brand-deep md:min-h-0">
      {children}
    </a>
  );
}

export function Notice({ tone = "quiet", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <p className={cn("mb-4 rounded-xl p-4", TONES[tone])}>{children}</p>;
}
