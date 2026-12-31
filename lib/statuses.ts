// The same lists as the CHECK constraints in supabase/migrations. A test compares them.
export const APPLICATION_STATUSES = [
  "planned", "researching", "preparing", "waiting_for_documents", "ready_to_submit", "submitted", "under_review",
  "additional_information_requested", "accepted", "rejected", "withdrawn", "closed",
] as const;
export const SCHOLARSHIP_STATUSES = [
  "not_started", "checking_requirements", "waiting_for_documents", "preparing", "ready_to_submit", "submitted", "under_review",
  "provisional_ranking", "eligible", "ineligible", "appeal_submitted", "final_result", "further_action_required", "completed",
] as const;
export const PRE_ENROLMENT_STATUSES = [
  "not_started", "preparing", "ready_to_submit", "submitted", "under_university_review", "additional_information_requested",
  "validated", "rejected", "completed",
] as const;
export const APPOINTMENT_STATUSES = [
  "not_scheduled", "request_in_progress", "obtained", "rescheduled", "attended", "completed", "cancelled",
] as const;
export const ARRIVAL_STATUSES = ["pending", "in_progress", "done", "not_needed"] as const;
export const TASK_STATUSES = ["open", "in_progress", "done", "cancelled"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const LETTER_KINDS = ["acceptance_letter", "rejection_letter", "eligibility_letter", "other"] as const;
/** Standard post-arrival items (FR-041). Titles are translated by key. */
export const ARRIVAL_ITEMS = ["university_enrolment", "tax_code", "residence_permit", "housing", "health_insurance"] as const;
