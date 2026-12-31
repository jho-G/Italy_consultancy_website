import { createEmployee } from "@/actions/people";
import { ActionForm } from "@/components/portal/action-form";
import { Card, PageHeader } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, LANGUAGES } from "@/lib/fields";
import { getT } from "@/lib/portal";
import { listRoles } from "@/lib/queries/admin";

export default async function NewEmployeePage({ params }: PageProps<"/[locale]/staff/employees/new">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "employees.manage");
  const roles = await asUser(session, listRoles);
  const field = fieldBuilder(t);
  return (
    <>
      <PageHeader title={t("employees.new")} description={t("employees.newBody")} />
      <Card>
        <ActionForm action={createEmployee} submit={t("employees.create")} fields={[
          field("full_name", "text", { required: true }), field("email", "email", { required: true }), field("phone", "tel"),
          field("preferred_language", "select", { required: true, options: LANGUAGES }),
          { name: "roles[]", label: t("fields.roles"), type: "group", options: roles.map((role) => ({ value: role.id, label: t(`roles.${role.key}`) })) },
        ]} />
      </Card>
    </>
  );
}
