import { DataTable, TextLink } from "@/components/portal/ui";
import { formatDateTime, type T } from "@/lib/portal";
import type { NotificationRow } from "@/lib/queries/shared";

function target(kind: "staff" | "student", { event_key, params }: NotificationRow): string {
  if (kind === "staff") return params.student_id ? `/students/${params.student_id}` : "/tasks";
  if (event_key.startsWith("document_")) return "/documents";
  return event_key.startsWith("application_") || event_key === "letter_released" ? "/applications" : "/progress";
}

export function NotificationList({ t, locale, kind, rows }: { t: T; locale: string; kind: "staff" | "student"; rows: NotificationRow[] }) {
  return (
    <DataTable
      rows={rows} empty={t("notifications.empty")}
      columns={[
        {
          label: t("notifications.event"),
          cell: (row) => (
            <>
              <TextLink href={`/${locale}/${kind}${target(kind, row)}`}>{t(`events.${row.event_key}`)}</TextLink>
              {!row.read_at && <span className="ml-2 rounded-full bg-rosso px-2 caption-4 text-white">{t("notifications.new")}</span>}
            </>
          ),
        },
        { label: t("fields.date"), cell: (row) => formatDateTime(locale, row.created_at) },
      ]}
    />
  );
}
