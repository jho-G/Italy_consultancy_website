import { describe, expect, it } from "vitest";
import { isReadyToIndex } from "@/lib/business-facts";
import { buildFaqJsonLd, faqKeys, serializeJsonLd } from "@/lib/faq";
import am from "@/messages/am.json";
import en from "@/messages/en.json";

function flatten(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as object).flatMap(([key, child]) => flatten(child, path ? `${path}.${key}` : key));
}

describe("messages", () => {
  it("has the same keys in English and Amharic", () => {
    const keys = (messages: unknown) => flatten(messages).map(([key]) => key).sort();
    expect(keys(am)).toEqual(keys(en));
  });

  it("has no empty strings", () => {
    expect([...flatten(en), ...flatten(am)].filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("follows the copy rules: no hyphens, dashes or exclamation marks", () => {
    expect([...flatten(en), ...flatten(am)].filter(([, text]) => /[-–—!]/.test(text))).toEqual([]);
  });

  it("does not repeat flyer claims we cannot support", () => {
    const copy = flatten(en).map(([, text]) => text).join(" ");
    expect(copy).not.toMatch(/assured|fully funded|90%|free accommodation|schengen/i);
  });

  it("has a question and answer for every FAQ key", () => {
    expect(Object.keys(en.faq.items).sort()).toEqual([...faqKeys].sort());
  });
});

describe("isReadyToIndex", () => {
  const complete = {
    studentsPlaced: "1",
    visaSuccessRate: "1%",
    price: "1 ETB",
    testimonial: { quote: "q", name: "n", detail: "d" },
  };
  it("is true only when every fact is supplied", () => {
    expect(isReadyToIndex(complete)).toBe(true);
    expect(isReadyToIndex({ ...complete, price: null })).toBe(false);
  });
});

describe("FAQ structured data", () => {
  it("cannot break out of its script tag", () => {
    const json = serializeJsonLd(buildFaqJsonLd([{ question: "</script>", answer: "a" }]));
    expect(json).not.toContain("<");
    expect(JSON.parse(json).mainEntity[0].name).toBe("</script>");
  });
});
