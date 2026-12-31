import { createStudent } from "@/actions/people";
import { ActionForm } from "@/components/portal/action-form";
import { Card, PageHeader } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, LANGUAGES, options } from "@/lib/fields";
import { getT } from "@/lib/portal";
import { staffDirectory, staffOptions } from "@/lib/queries/staff";

export default async function NewStudentPage({ params }: PageProps<"/[locale]/staff/students/new">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "students.create");
  const staff = await asUser(session, staffDirectory);
  const field = fieldBuilder(t);
  return (
    <>
      <PageHeader title={t("students.new")} description={t("students.newBody")} />
      <Card>
        <ActionForm action={createStudent} submit={t("students.create")} fields={[
          field("full_name", "text", { required: true }), field("email", "email", { required: true }), field("phone", "tel", { required: true }),
          field("preferred_language", "select", { required: true, options: LANGUAGES }),
          field("degree_level", "select", { required: true, options: options(t, "degrees", ["bachelor", "master"]) }),
          field("counselor", "select", { required: true, options: staffOptions(staff.filter((person) => person.role_keys.includes("counselor"))), hint: t("students.counselorHint") }),
          field("field_of_study"), field("intake"),
        ]} />
      </Card>
    </>
  );
}
