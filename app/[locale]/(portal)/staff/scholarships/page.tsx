import { saveAuthority, saveProgram } from "@/actions/applications";
import { ActionForm, type Field } from "@/components/portal/action-form";
import { Card, DataTable, Expand, PageHeader } from "@/components/portal/ui";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { fieldBuilder } from "@/lib/fields";
import { formatDate, getT } from "@/lib/portal";
import { listAuthorities, listPrograms, listYears, type ProgramRow } from "@/lib/queries/staff";

export default async function ScholarshipsPage({ params }: PageProps<"/[locale]/staff/scholarships">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  const manage = can(session, "scholarships.manage");
  const { authorities, programs, years } = await asUser(session, async (db) => ({
    authorities: await listAuthorities(db), programs: await listPrograms(db), years: await listYears(db),
  }));
  const authorityFields = (row?: object): Field[] => {
    const field = fieldBuilder(t, row);
    return [field("name", "text", { required: true }), field("region"), field("website_url", "url"), field("notes", "textarea")];
  };
  const programFields = (row?: ProgramRow): Field[] => {
    const field = fieldBuilder(t, row);
    return [
      field("authority_id", "select", { required: true, options: authorities.map(({ id, name }) => ({ value: id, label: name })) }),
      field("academic_year_id", "select", { required: true, options: years.map(({ id, label }) => ({ value: id, label })) }),
      field("name", "text", { required: true }), field("opens_on", "date"), field("deadline", "date"), field("ranking_date", "date"), field("appeal_deadline", "date"),
      field("source_url", "url"), field("verified_on", "date"), field("requirements", "textarea"),
      field("required_documents", "textarea", { defaultValue: row?.required_documents.join("\n"), hint: t("scholarships.documentsHint") }),
    ];
  };
  return (
    <>
      <PageHeader title={t("nav.scholarships")} description={t("scholarships.intro")} />
      <div className="grid gap-6">
        <Card title={t("scholarships.authorities")}>
          <DataTable rows={authorities} empty={t("common.empty")} columns={[
            { label: t("fields.name"), cell: (row) => row.name }, { label: t("fields.region"), cell: (row) => row.region ?? "–" },
            ...(manage ? [{ label: t("common.actions"), cell: (row: (typeof authorities)[number]) => <Expand label={t("common.edit")}><ActionForm action={saveAuthority} hidden={{ id: row.id }} submit={t("common.save")} fields={authorityFields(row)} /></Expand> }] : []),
          ]} />
          {manage && <div className="pt-4"><Expand label={t("scholarships.addAuthority")}><ActionForm action={saveAuthority} submit={t("common.add")} fields={authorityFields()} resetOnSuccess /></Expand></div>}
        </Card>
        <Card title={t("scholarships.programs")}>
          <DataTable rows={programs} empty={t("common.empty")} columns={[
            { label: t("fields.name"), cell: (row) => row.name }, { label: t("fields.authority"), cell: (row) => row.authority }, { label: t("fields.year"), cell: (row) => row.year },
            { label: t("fields.deadline"), cell: (row) => formatDate(locale, row.deadline) }, { label: t("fields.verified_on"), cell: (row) => formatDate(locale, row.verified_on) },
            ...(manage ? [{ label: t("common.actions"), cell: (row: ProgramRow) => <Expand label={t("common.edit")}><ActionForm action={saveProgram} hidden={{ id: row.id }} submit={t("common.save")} fields={programFields(row)} /></Expand> }] : []),
          ]} />
          {manage && <div className="pt-4"><Expand label={t("scholarships.addProgram")}><ActionForm action={saveProgram} submit={t("common.add")} fields={programFields()} resetOnSuccess /></Expand></div>}
        </Card>
      </div>
    </>
  );
}
