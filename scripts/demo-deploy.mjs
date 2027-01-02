// Publishes this branch to the demo site: npm run demo:deploy
// Add --skip-build to publish the build that is already in .open-next.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const run = (...args) =>
  execFileSync("npx", ["opennextjs-cloudflare", ...args], { stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_SITE_URL: "" } });

if (!process.argv.includes("--skip-build")) run("build");

// OpenNext copies .env.local into the Worker. The demo gets its settings from
// Cloudflare secrets, so this computer's development values are taken out.
writeFileSync(".open-next/cloudflare/next-env.mjs", "export const production = {};\nexport const development = {};\nexport const test = {};\n");

const secrets = existsSync(".env.local")
  ? [...readFileSync(".env.local", "utf8").matchAll(/^\w*(?:SECRET|KEY)\w*=["']?([^"'\n]{16,})/gm)].map((match) => match[1])
  : [];
for (const entry of readdirSync(".open-next", { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const body = readFileSync(file, "latin1");
  if (secrets.some((secret) => body.includes(secret))) throw new Error(`${file} contains a secret from .env.local. Nothing was published.`);
}

run("deploy", "--env", "demo");
