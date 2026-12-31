import { saveCourse, saveIntake, saveUniversity, saveYear } from "@/actions/applications";
import { ActionForm, type Field } from "@/components/portal/action-form";
import { Card, DataTable, Expand, PageHeader, Status } from "@/components/portal/ui";
import type { FormAction } from "@/lib/actions";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, options } from "@/lib/fields";
import { formatDate, getT } from "@/lib/portal";
import { listCourses, listIntakes, listUniversities, listYears } from "@/lib/queries/staff";

export default async function DirectoryPage({ params }: PageProps<"/[locale]/staff/directory">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale);
  const manage = can(session, "universities.manage");
  const { years, universities, courses, intakes } = await asUser(session, async (db) => ({
    years: await listYears(db), universities: await listUniversities(db), courses: await listCourses(db), intakes: await listIntakes(db),
  }));

  const yearFields = (row?: object): Field[] => {
    const field = fieldBuilder(t, row);
    return [field("label", "text", { required: true, hint: "2027/2028" }), field("starts_on", "date"), field("ends_on", "date"), field("rules_source_url", "url"), field("rules_notes", "textarea"), field("is_active", "checkbox")];
  };
  const universityFields = (row?: object): Field[] => {
    const field = fieldBuilder(t, row);
    return [field("name", "text", { required: true }), field("city"), field("region"), field("website_url", "url"), field("notes", "textarea")];
  };
  const courseFields = (row?: object): Field[] => {
    const field = fieldBuilder(t, row);
    return [
      field("university_id", "select", { required: true, options: universities.map(({ id, name }) => ({ value: id, label: name })) }), field("name", "text", { required: true }),
      field("degree_level", "select", { required: true, options: options(t, "degrees", ["bachelor", "master"]) }),
      field("language", "text", { required: true, ...(!row && { defaultValue: "English" }) }), field("website_url", "url"),
    ];
  };
  const intakeFields = (row?: object): Field[] => {
    const field = fieldBuilder(t, row);
    return [
      field("course_id", "select", { required: true, options: courses.map((course) => ({ value: course.id, label: `${course.university}, ${course.name}` })) }),
      field("academic_year_id", "select", { required: true, options: years.map(({ id, label }) => ({ value: id, label })) }),
      field("label", "text", { required: true, ...(!row && { defaultValue: "Main" }) }), field("opens_on", "date"), field("deadline", "date"), field("pre_evaluation_deadline", "date"),
      field("preenrolment_deadline", "date"), field("source_url", "url"), field("verified_on", "date"),
    ];
  };
  const add = (label: string, action: FormAction, fields: Field[]) =>
    manage && <div className="pt-4"><Expand label={label}><ActionForm action={action} submit={t("common.add")} fields={fields} resetOnSuccess /></Expand></div>;
  const edit = <Row extends { id: string }>(action: FormAction, fields: (row: Row) => Field[]) =>
    manage ? [{ label: t("common.actions"), cell: (row: Row) => <Expand label={t("common.edit")}><ActionForm action={action} hidden={{ id: row.id }} submit={t("common.save")} fields={fields(row)} /></Expand> }] : [];

  return (
    <>
      <PageHeader title={t("nav.directory")} description={t("directory.intro")} />
      <div className="grid gap-6">
        <Card title={t("directory.years")}>
          <DataTable rows={years} empty={t("common.empty")} columns={[
            { label: t("fields.label"), cell: (row) => row.label }, { label: t("fields.starts_on"), cell: (row) => formatDate(locale, row.starts_on) },
            { label: t("fields.is_active"), cell: (row) => (row.is_active ? <Status t={t} value="active" /> : "–") }, { label: t("fields.rules_notes"), cell: (row) => row.rules_notes ?? "–" }, ...edit(saveYear, yearFields),
          ]} />
          {add(t("directory.addYear"), saveYear, yearFields())}
        </Card>
        <Card title={t("directory.universities")}>
          <DataTable rows={universities} empty={t("common.empty")} columns={[
            { label: t("fields.name"), cell: (row) => row.name }, { label: t("fields.city"), cell: (row) => row.city ?? "–" }, { label: t("fields.region"), cell: (row) => row.region ?? "–" }, ...edit(saveUniversity, universityFields),
          ]} />
          {add(t("directory.addUniversity"), saveUniversity, universityFields())}
        </Card>
        <Card title={t("directory.courses")}>
          <DataTable rows={courses} empty={t("common.empty")} columns={[
            { label: t("fields.name"), cell: (row) => row.name }, { label: t("fields.university"), cell: (row) => row.university },
            { label: t("fields.degree_level"), cell: (row) => t(`degrees.${row.degree_level}`) }, { label: t("fields.language"), cell: (row) => row.language }, ...edit(saveCourse, courseFields),
          ]} />
          {add(t("directory.addCourse"), saveCourse, courseFields())}
        </Card>
        <Card title={t("directory.intakes")}>
          <DataTable rows={intakes} empty={t("common.empty")} columns={[
            { label: t("fields.course"), cell: (row) => `${row.university}, ${row.course}` }, { label: t("fields.year"), cell: (row) => `${row.year}, ${row.label}` },
            { label: t("fields.opens_on"), cell: (row) => formatDate(locale, row.opens_on) }, { label: t("fields.deadline"), cell: (row) => formatDate(locale, row.deadline) },
            { label: t("fields.verified_on"), cell: (row) => formatDate(locale, row.verified_on) }, ...edit(saveIntake, intakeFields),
          ]} />
          {add(t("directory.addIntake"), saveIntake, intakeFields())}
        </Card>
      </div>
    </>
  );
}
