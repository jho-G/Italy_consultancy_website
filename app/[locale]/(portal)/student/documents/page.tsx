import { uploadMyDocument } from "@/actions/documents";
import { ActionForm } from "@/components/portal/action-form";
import { Card, FileLink, Notice, PageHeader, Status } from "@/components/portal/ui";
import { asUser, requireStudent } from "@/lib/auth/session";
import { getT } from "@/lib/portal";
import { myDocuments, myProfile } from "@/lib/queries/student";

export default async function MyDocumentsPage({ params }: PageProps<"/[locale]/student/documents">) {
  const { locale } = await params;
  const t = await getT(locale);
  const session = await requireStudent(locale);
  const { documents, active } = await asUser(session, async (db) => ({
    documents: await myDocuments(db), active: (await myProfile(db))?.case_status === "active",
  }));
  return (
    <>
      <PageHeader title={t("nav.documents")} description={t("documents.intro")} />
      <ul className="grid gap-4 lg:grid-cols-2">
        {documents.filter((item) => item.status !== "not_required").map((item) => {
          const image = item.allowed_format === "image";
          return (
            <li key={item.id} id={item.id} className="scroll-mt-4">
              <Card className="h-full">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="title-1">{item.document_key ? t(`documentTypes.${item.document_key}`) : item.custom_label}</h2>
                    <p className="body-6 text-muted">{t(item.is_required ? "documents.required" : "common.optional")} · {t(image ? "documents.imageRule" : "documents.pdfRule")}</p>
                  </div>
                  <Status t={t} value={item.status} />
                </div>
                <div className="grid gap-3 pt-3">
                  {item.rejection_reason_key && (
                    <Notice tone="bad">{t(`reasons.${item.rejection_reason_key}`)}{item.rejection_note && ` ${item.rejection_note}`}</Notice>
                  )}
                  {item.current_version_id && <FileLink kind="document" id={item.current_version_id}>{item.current_filename}</FileLink>}
                  {active && ["missing", "rejected"].includes(item.status) && (
                    <ActionForm
                      action={uploadMyDocument} hidden={{ id: item.id }} submit={t("documents.upload")} resetOnSuccess
                      fields={[{ name: "file", label: t("fields.file"), type: "file", required: true, accept: image ? "image/jpeg,image/png" : "application/pdf" }]}
                    />
                  )}
                  {item.recognition_steps.length > 0 && (
                    <div>
                      <h3 className="pb-2 title-4 text-muted">{t("documents.recognition")}</h3>
                      <ul className="grid gap-2">
                        {item.recognition_steps.map((step) => (
                          <li key={step.step_key} className="flex items-center justify-between gap-4">{t(`steps.${step.step_key}`)}<Status t={t} value={step.status} /></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}
