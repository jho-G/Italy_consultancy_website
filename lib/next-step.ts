export type NextStepKey = "completed" | "fix_document" | "upload_document" | "info_requested" | "working";
interface Input {
  caseStatus: string;
  documents: { id: string; status: string; is_required: boolean }[];
  applications: { visible_status: string }[];
  preEnrolments: { status: string }[];
  scholarships: { status: string }[];
}

/** The one thing a student should do now, most urgent first (FR-049). */
export function nextStep({ caseStatus, documents, applications, preEnrolments, scholarships }: Input): { key: NextStepKey; documentId?: string; count: number } {
  if (caseStatus === "completed") return { key: "completed", count: 0 };
  const rejected = documents.filter((item) => item.status === "rejected");
  if (rejected[0]) return { key: "fix_document", documentId: rejected[0].id, count: rejected.length };
  const missing = documents.filter((item) => item.status === "missing" && item.is_required);
  if (missing[0]) return { key: "upload_document", documentId: missing[0].id, count: missing.length };
  const asked =
    applications.filter((item) => item.visible_status === "additional_information_requested").length +
    preEnrolments.filter((item) => item.status === "additional_information_requested").length +
    scholarships.filter((item) => item.status === "further_action_required").length;
  return asked > 0 ? { key: "info_requested", count: asked } : { key: "working", count: 0 };
}
