import { describe, expect, it } from "vitest";
import am from "@/messages/portal/am.json";
import en from "@/messages/portal/en.json";

function flatten(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as object).flatMap(([key, child]) =>
    flatten(child, path ? `${path}.${key}` : key),
  );
}

describe("portal messages", () => {
  it("has the same keys in English and Amharic", () => {
    const keys = (messages: unknown) => flatten(messages).map(([key]) => key).sort();
    expect(keys(am)).toEqual(keys(en));
  });

  it("has no empty strings", () => {
    expect([...flatten(en), ...flatten(am)].filter(([, text]) => !text.trim())).toEqual([]);
  });
});
