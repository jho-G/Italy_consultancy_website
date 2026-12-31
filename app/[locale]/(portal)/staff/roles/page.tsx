import { setRolePermissions } from "@/actions/people";
import { ActionForm } from "@/components/portal/action-form";
import { Expand, PageHeader } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { listPermissions, listRoles } from "@/lib/queries/admin";

export default async function RolesPage({ params }: PageProps<"/[locale]/staff/roles">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "roles.manage");
  const { roles, permissions } = await asUser(session, async (db) => ({ roles: await listRoles(db), permissions: await listPermissions(db) }));
  return (
    <>
      <PageHeader title={t("nav.roles")} description={t("roles.intro")} />
      <div className="grid gap-3 rounded-2xl bg-white p-4">
        {roles.filter((role) => role.key !== "super_admin").map((role) => (
          <Expand key={role.id} label={`${t(`roles.${role.key}`)} (${role.permission_ids.length})`}>
            <ActionForm action={setRolePermissions} hidden={{ id: role.id }} submit={t("common.save")} confirm={t("roles.confirm")} fields={[{
              name: "permissions[]", label: t("roles.permissions"), type: "group", checked: role.permission_ids,
              options: permissions.map(({ id, key }) => ({ value: id, label: t(`permissions.${key.replace(".", "_")}`) })),
            }]} />
          </Expand>
        ))}
      </div>
    </>
  );
}
