import { updateTask } from "@/actions/work";
import { ActionForm } from "@/components/portal/action-form";
import { DataTable, Status, TextLink } from "@/components/portal/ui";
import { options } from "@/lib/fields";
import { formatDateTime, type T } from "@/lib/portal";
import { nameOf, type StaffName, type TaskRow } from "@/lib/queries/staff";
import { TASK_STATUSES } from "@/lib/statuses";

export function TaskTable({ t, locale, rows, staff }: { t: T; locale: string; rows: TaskRow[]; staff: StaffName[] }) {
  return (
    <DataTable
      rows={rows} empty={t("tasks.empty")}
      columns={[
        {
          label: t("fields.task"),
          cell: (row) => (
            <>
              <span className="title-3">{row.task_type === "manual" ? row.title : t(`taskTypes.${row.task_type}`)}</span>
              {row.description && <span className="block body-6 text-muted">{row.description}</span>}
            </>
          ),
        },
        { label: t("fields.student"), cell: (row) => (row.student_id && row.student_name ? <TextLink href={`/${locale}/staff/students/${row.student_id}`}>{row.student_name}</TextLink> : "–") },
        ...(staff.length > 0 ? [{ label: t("fields.assigned_to"), cell: (row: TaskRow) => nameOf(staff, row.assigned_to) }] : []),
        { label: t("fields.due_on"), cell: (row) => formatDateTime(locale, row.due_at) },
        { label: t("fields.priority"), cell: (row) => <Status t={t} value={row.priority} /> },
        {
          label: t("fields.status"),
          cell: (row) => (
            <details>
              <summary className="cursor-pointer list-none py-2"><Status t={t} value={row.status} /></summary>
              <ActionForm action={updateTask} hidden={{ id: row.id }} submit={t("common.save")}
                fields={[{ name: "status", label: t("fields.status"), type: "select", required: true, defaultValue: row.status, options: options(t, "status", TASK_STATUSES) }]} />
            </details>
          ),
        },
      ]}
    />
  );
}
