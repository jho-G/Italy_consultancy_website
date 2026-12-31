import Link from "next/link";
import { NotificationList } from "@/components/portal/notifications";
import { Card, PageHeader, Stat, Status } from "@/components/portal/ui";
import { buttonStyle } from "@/components/ui/button";
import { asUser, requireStudent } from "@/lib/auth/session";
import { nextStep } from "@/lib/next-step";
import { getT } from "@/lib/portal";
import { listNotifications } from "@/lib/queries/shared";
import { myApplications, myAppointments, myArrivalItems, myDocuments, myPreEnrolments, myProfile, myScholarships } from "@/lib/queries/student";

export default async function StudentDashboard({ params }: PageProps<"/[locale]/student">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const data = await asUser(session, async (db) => ({
    profile: (await myProfile(db))!,
    documents: await myDocuments(db),
    ...(await myApplications(db)),
    scholarships: await myScholarships(db),
    preEnrolments: await myPreEnrolments(db),
    appointments: await myAppointments(db),
    arrival: await myArrivalItems(db),
    notifications: await listNotifications(db, session, 5),
  }));
  const step = nextStep({ ...data, caseStatus: data.profile.case_status });
  const stepHref = step.documentId ? `/documents#${step.documentId}` : step.key === "info_requested" ? "/progress" : null;
  const needed = data.documents.filter((item) => item.is_required && item.status !== "not_required");
  const base = `/${locale}/student`;
  return (
    <>
      <PageHeader title={t("student.welcome", { name: data.profile.full_name })} description={data.profile.student_number} />
      <div className="grid gap-6">
        <section aria-labelledby="next-step" className="rounded-3xl bg-brand p-6 text-white md:p-8">
          <h2 id="next-step" className="title-4">{t("student.nextStep")}</h2>
          <p className="pt-2 heading-5">{t(`nextStep.${step.key}`, { count: step.count })}</p>
          {stepHref && <Link href={base + stepHref} className={`${buttonStyle({ variant: "secondary" })} mt-6 border-0 text-brand`}>{t("student.goToStep")}</Link>}
        </section>
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3">
          <Stat label={t("nav.documents")} href={`${base}/documents`} value={`${needed.filter((item) => item.status === "approved").length} / ${needed.length}`} />
          <Stat label={t("nav.applications")} href={`${base}/applications`} value={data.applications.length + data.inPreparation} />
          <Stat label={t("nav.scholarships")} href={`${base}/progress`} value={data.scholarships.length} />
          <Stat label={t("modules.preEnrolment")} href={`${base}/progress`} value={data.preEnrolments[0] ? <Status t={t} value={data.preEnrolments[0].status} /> : "–"} />
          <Stat label={t("modules.appointments")} href={`${base}/progress`} value={data.appointments[0] ? <Status t={t} value={data.appointments[0].status} /> : "–"} />
          <Stat label={t("modules.arrival")} href={`${base}/progress`} value={`${data.arrival.filter((item) => item.status === "done").length} / ${data.arrival.length}`} />
        </div>
        <Card title={t("student.latest")}><NotificationList t={t} locale={locale} kind="student" rows={data.notifications} /></Card>
      </div>
    </>
  );
}
