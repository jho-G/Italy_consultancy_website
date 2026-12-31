// Prints the secret key of the local Supabase Storage, for SUPABASE_SECRET_KEY in .env.local.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function localStorageKey(container = "supabase_storage_yg-italy") {
  const env = JSON.parse(execFileSync("docker", ["inspect", "--format", "{{json .Config.Env}}", container], { encoding: "utf8" }));
  const entry = env.find((line) => line.startsWith("SERVICE_KEY="));
  if (!entry) throw new Error("The local storage container has no SERVICE_KEY.");
  return entry.slice("SERVICE_KEY=".length);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(localStorageKey());
