import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import am from "@/messages/portal/am.json";
import en from "@/messages/portal/en.json";

function flatten(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  return Object.entries(value as object).flatMap(([key, child]) =>
    flatten(child, path ? `${path}.${key}` : key),
  );
}

const sources = ["app/[locale]/(portal)", "components/portal", "lib"].flatMap((folder) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => readFileSync(join(folder, file), "utf8")),
).join("\n");

describe("portal messages", () => {
  it("has the same keys in English and Amharic", () => {
    const keys = (messages: unknown) => flatten(messages).map(([key]) => key).sort();
    expect(keys(am)).toEqual(keys(en));
  });

  it("uses the same values, such as {count}, in both languages", () => {
    const names = (text: string) => [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]))].sort();
    const amharic = Object.fromEntries(flatten(am));
    expect(flatten(en).filter(([key, text]) => String(names(text)) !== String(names(amharic[key]!)))).toEqual([]);
  });

  it("has no empty strings", () => {
    expect([...flatten(en), ...flatten(am)].filter(([, text]) => !text.trim())).toEqual([]);
  });

  // The portal passes keys as plain text, so TypeScript cannot check them.
  it("has text for every key the code uses", () => {
    const known = new Set(flatten(en).map(([key]) => key));
    const groups = new Set([...known].map((key) => key.split(".").slice(0, -1).join(".")));
    const written = [...sources.matchAll(/["'](\w+\.\w+)["']/g)].map((match) => match[1]!).filter((key) => groups.has(key.split(".")[0]!));
    const permission = /\.(manage|view|run|create|update|assign|complete|review|release|visibility|view_all|view_assigned|upload_for_student)$/;
    expect(written.filter((key) => !known.has(key) && !permission.test(key))).toEqual([]);
    const dynamic = [...sources.matchAll(/t\(`(\w+)\.\$\{/g)].map((match) => match[1]!);
    expect(dynamic.length).toBeGreaterThan(10);
    expect(dynamic.filter((group) => !groups.has(group))).toEqual([]);
  });

  it("has text for every error and message the server can return", () => {
    const server = readdirSync("actions").map((file) => readFileSync(join("actions", file), "utf8")).join("\n") + sources;
    const errors = [...server.matchAll(/(?:ActionError|FileError)\("(\w+)"\)|error: "(\w+)"/g)].map((match) => (match[1] ?? match[2])!);
    const messages = [...server.matchAll(/message: "(\w+)"/g)].map((match) => match[1]!);
    expect(errors.filter((key) => !(key in en.errors))).toEqual([]);
    expect(messages.filter((key) => !(key in en.messages))).toEqual([]);
  });
});
