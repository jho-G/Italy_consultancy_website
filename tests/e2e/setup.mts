import { localStorageKey } from "../../scripts/local-storage-key.mjs";
import { createTestDatabase, dropTestDatabase } from "../support/database.mjs";

const BUCKET = "yg-italy-e2e";

async function storage(method: string, path: string, body?: object) {
  const key = localStorageKey();
  return fetch(`http://127.0.0.1:54331/storage/v1${path}`, {
    method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
  });
}

async function removeBucket() {
  await storage("POST", `/bucket/${BUCKET}/empty`);
  await storage("DELETE", `/bucket/${BUCKET}`);
}

export default async function setup() {
  // A stand-in kept running from an earlier run still holds its emails.
  await fetch("http://127.0.0.1:3199/", { method: "DELETE" });
  await createTestDatabase("yg_test_e2e");
  await removeBucket();
  const created = await storage("POST", "/bucket", { id: BUCKET, name: BUCKET, public: false });
  if (!created.ok) throw new Error(`Could not create the test bucket: ${await created.text()}`);
  return async () => {
    await removeBucket();
    await dropTestDatabase("yg_test_e2e");
  };
}
