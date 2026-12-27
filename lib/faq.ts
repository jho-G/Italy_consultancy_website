export const faqKeys = ["scholarship", "ielts", "degrees", "work", "visa", "price"] as const;
export type FaqKey = (typeof faqKeys)[number];

export interface FaqEntry {
  question: string;
  answer: string;
}

/** Structured data that lets search and answer engines read the FAQ. */
export function buildFaqJsonLd(entries: readonly FaqEntry[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}

/** Escapes "<" so content can never close the surrounding script tag. */
export function serializeJsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
