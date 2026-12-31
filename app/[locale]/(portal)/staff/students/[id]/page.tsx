import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ApplicationsTab, ArrivalTab, DocumentsTab, OverviewTab, ScholarshipsTab, TasksTab, VisaTab } from "@/components/portal/student-tabs";
import { Notice, PageHeader, Status } from "@/components/portal/ui";
import { asUser, requireStaff } from "@/lib/auth/session";
import { getT, isUuid, readSearch } from "@/lib/portal";
import { getStudent, staffDirectory } from "@/lib/queries/staff";

const TABS = { overview: OverviewTab, documents: DocumentsTab, applications: ApplicationsTab, scholarships: ScholarshipsTab, visa: VisaTab, arrival: ArrivalTab, tasks: TasksTab };

export default async function StudentPage({ params, searchParams }: PageProps<"/[locale]/staff/students/[id]">) {
  const { locale, id } = await params;
  const t = await getT(locale);
  const session = await requireStaff(locale, "students.view_all", "students.view_assigned");
  if (!isUuid(id)) notFound();
  const { get } = await readSearch(searchParams);
  const tab = (Object.keys(TABS) as (keyof typeof TABS)[]).find((name) => name === get("tab")) ?? "overview";
  // One transaction for the page. Each tab loads only its own data.
  const page = await asUser(session, async (db): Promise<ReactNode> => {
    const student = await getStudent(db, id);
    if (!student) return null;
    const staff = await staffDirectory(db);
    return (
      <>
        <PageHeader title={student.full_name} description={`${student.student_number} · ${t(`degrees.${student.degree_level}`)}`}>
          <Status t={t} value={student.is_active ? student.case_status : "deactivated"} />
        </PageHeader>
        {get("emailFailed") && <Notice tone="bad">{t("errors.email_failed")}</Notice>}
        <nav aria-label={t("students.sections")} className="-mx-1 flex gap-1 overflow-x-auto pb-4">
          {Object.keys(TABS).map((name) => (
            <Link key={name} href={`?tab=${name}`} aria-current={name === tab ? "page" : undefined}
              className="flex min-h-11 items-center whitespace-nowrap rounded-lg px-4 title-4 text-muted hover:bg-white aria-[current=page]:bg-brand aria-[current=page]:text-white">
              {t(`tabs.${name}`)}
            </Link>
          ))}
        </nav>
        {await TABS[tab]({ t, locale, db, session, student, staff })}
      </>
    );
  });
  if (!page) notFound();
  return page;
}
