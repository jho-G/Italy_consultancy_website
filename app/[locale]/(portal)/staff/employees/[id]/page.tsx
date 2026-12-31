import { notFound } from "next/navigation";
import { resetEmployeeMfa, sendAccessLink, setAccountActive, setEmployeeRoles, updateAccount } from "@/actions/people";
import { ActionForm } from "@/components/portal/action-form";
import { Card, DataTable, Notice, PageHeader, Status, TextLink } from "@/components/portal/ui";
import { asUser, can, requireStaff } from "@/lib/auth/session";
import { fieldBuilder, LANGUAGES } from "@/lib/fields";
import { getT, isUuid, readSearch } from "@/lib/portal";
import { countOpenTasks, getEmployee, getOpenWork, listRoles } from "@/lib/queries/admin";

export default async function EmployeePage({ params, searchParams }: PageProps<"/[locale]/staff/employees/[id]">) {
  const { locale, id } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "employees.manage");
  if (!isUuid(id)) notFound();
  const { get } = await readSearch(searchParams);
  const { employee, roles, work, tasks } = await asUser(session, async (db) => ({
    employee: await getEmployee(db, id), roles: await listRoles(db), work: await getOpenWork(db, id), tasks: await countOpenTasks(db, id),
  }));
  if (!employee) notFound();
  const field = fieldBuilder(t, employee);
  const isSelf = employee.id === session.id;
  return (
    <>
      <PageHeader title={employee.full_name} description={employee.email}><Status t={t} value={employee.is_active ? "active" : "deactivated"} /></PageHeader>
      {get("emailFailed") && <Notice tone="bad">{t("errors.email_failed")}</Notice>}
      {!employee.is_active && (work.length > 0 || tasks > 0) && <Notice tone="bad">{t("employees.reassign", { students: work.length, tasks })}</Notice>}
      <div className="grid gap-6">
        <Card title={t("employees.account")}>
          <ActionForm action={updateAccount} hidden={{ id }} submit={t("common.save")} fields={[
            field("full_name", "text", { required: true }), field("email", "email", { required: true, hint: t("employees.emailHint") }), field("phone", "tel"),
            field("preferred_language", "select", { required: true, options: LANGUAGES }),
          ]} />
          {!isSelf && (
            <div className="flex flex-wrap gap-3 pt-6">
              {employee.is_active && (
                <>
                  <ActionForm inline variant="secondary" action={sendAccessLink} hidden={{ id, purpose: "invite" }} submit={t("employees.sendInvite")} confirm={t("employees.sendConfirm")} />
                  <ActionForm inline variant="secondary" action={sendAccessLink} hidden={{ id, purpose: "password_reset" }} submit={t("employees.sendReset")} confirm={t("employees.sendConfirm")} />
                  <ActionForm inline variant="secondary" action={resetEmployeeMfa} hidden={{ id }} submit={t("employees.resetMfa")} confirm={t("employees.resetMfaConfirm")} />
                </>
              )}
              <ActionForm inline variant={employee.is_active ? "danger" : "secondary"} action={setAccountActive} hidden={{ id, active: employee.is_active ? "no" : "yes" }}
                submit={t(employee.is_active ? "employees.deactivate" : "employees.activate")} confirm={t(employee.is_active ? "employees.deactivateConfirm" : "employees.activateConfirm")} />
            </div>
          )}
        </Card>
        {can(session, "roles.manage") && !isSelf && (
          <Card title={t("fields.roles")}>
            <ActionForm action={setEmployeeRoles} hidden={{ id }} submit={t("common.save")} confirm={t("employees.rolesConfirm")} fields={[
              { name: "roles[]", label: t("fields.roles"), type: "group", checked: employee.role_ids, options: roles.map((role) => ({ value: role.id, label: t(`roles.${role.key}`) })) },
            ]} />
          </Card>
        )}
        <Card title={t("employees.students")}>
          <DataTable rows={work} empty={t("employees.noStudents")} columns={[
            { label: t("fields.student"), cell: (row) => <TextLink href={`/${locale}/staff/students/${row.student_id}`}>{row.full_name}</TextLink> },
            { label: t("fields.responsibility"), cell: (row) => t(`responsibilities.${row.responsibility}`) },
          ]} />
        </Card>
      </div>
    </>
  );
}
