/**
 * Facts only the business can supply. `null` means "not confirmed yet": the
 * page then shows a clearly marked placeholder and asks search engines not to
 * index it. Never fill these with estimates.
 */
export interface BusinessFacts {
  /** For example "120". Count only students who actually enrolled. */
  studentsPlaced: string | null;
  /** For example "87%". Approved visas divided by all visa applications. */
  visaSuccessRate: string | null;
  /** For example "15,000 ETB". */
  price: string | null;
  /** Use only with the student's written permission. */
  testimonial: { quote: string; name: string; detail: string } | null;
}

export const businessFacts: BusinessFacts = {
  studentsPlaced: null,
  visaSuccessRate: null,
  price: null,
  testimonial: null,
};

export function isReadyToIndex(facts: BusinessFacts): boolean {
  return Object.values(facts).every((fact) => fact !== null);
}
