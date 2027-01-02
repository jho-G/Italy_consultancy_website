// Puts the demo site back to its starting data: npm run demo:reset
// It can only reach the demo project named below, and the SQL itself refuses any
// database without the demo marker. Needs "npx supabase login" on this computer.
import { execFileSync } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { BUCKET, buildDemo, resetSql } from "./demo-data.mjs";

const PROJECT = "wmblzajbttyjtgrypkvq"; // yg-italy-demo
const STORAGE = `https://${PROJECT}.supabase.co/storage/v1`;
const LOGINS = join(homedir(), "yg-italy-demo-logins.json");

const supabase = (...args) => execFileSync("npx", ["supabase", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Kept outside the repository and reused, so the logins survive a reset. */
function readLogins() {
  const logins = existsSync(LOGINS) ? JSON.parse(readFileSync(LOGINS, "utf8")) : {};
  for (const [key, email] of [["admin", "admin@demo.example"], ["hana", "employee@demo.example"], ["student", "student@demo.example"]]) {
    logins[key] ??= { email, password: `Italy-${randomBytes(3).toString("hex")}-${randomBytes(3).toString("hex")}` };
  }
  writeFileSync(LOGINS, JSON.stringify(logins, null, 2), { mode: 0o600 });
  return logins;
}

/** Lighter than the real setting, so logins fit Cloudflare's free plan. Fine for random demo passwords only. */
function demoHash(password) {
  const cost = { N: 2 ** 12, r: 8, p: 1 };
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize("NFKC"), salt, 32, cost);
  return ["scrypt", cost.N, cost.r, cost.p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function samplePdf({ title, person }) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText("SAMPLE DOCUMENT", { x: 60, y: 740, size: 28, font });
  page.drawText(title[0].toUpperCase() + title.slice(1), { x: 60, y: 690, size: 20, font });
  page.drawText(person, { x: 60, y: 655, size: 16, font });
  page.drawText("Invented for the YG Italy demo. This is not a real person or document.", { x: 60, y: 610, size: 12, font });
  return pdf.save();
}

/** A plain grey portrait outline, so no real face is used. */
function samplePhoto() {
  const [width, height] = [240, 320];
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const head = (x - 120) ** 2 + (y - 125) ** 2 < 55 ** 2;
      const body = ((x - 120) / 95) ** 2 + ((y - 320) / 110) ** 2 < 1;
      rows.fill(head || body ? 150 : 225, y * (width * 3 + 1) + 1 + x * 3, y * (width * 3 + 1) + 4 + x * 3);
    }
  }
  const crc = (bytes) => {
    let value = ~0;
    for (const byte of bytes) {
      value ^= byte;
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return ~value >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    const sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

async function uploadFiles(files) {
  const keys = JSON.parse(supabase("projects", "api-keys", `--remote=${PROJECT}`, "--reveal", "-o", "json"));
  const secret = keys.find(({ type }) => type === "secret").api_key;
  const headers = { apikey: secret, Authorization: `Bearer ${secret}` };
  const found = await fetch(`${STORAGE}/bucket/${BUCKET}`, { headers });
  if (!found.ok) {
    const created = await fetch(`${STORAGE}/bucket`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 3145728, allowed_mime_types: ["application/pdf", "image/jpeg", "image/png"] }),
    });
    if (!created.ok) throw new Error(`Could not create the file bucket: ${await created.text()}`);
  }
  const photo = samplePhoto();
  const queue = [...files];
  const worker = async () => {
    for (let file = queue.pop(); file; file = queue.pop()) {
      const response = await fetch(`${STORAGE}/object/${BUCKET}/${file.path}`, {
        method: "POST", body: file.kind === "photo" ? photo : await samplePdf(file),
        headers: { ...headers, "x-upsert": "true", "Content-Type": file.kind === "photo" ? "image/png" : "application/pdf" },
      });
      if (!response.ok) throw new Error(`Could not upload ${file.path}: ${await response.text()}`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

const logins = readLogins();
const passwordHashes = Object.fromEntries(Object.entries(logins).map(([key, { password }]) => [key, demoHash(password)]));
const { files, sql } = buildDemo({ passwordHashes });
const folder = mkdtempSync(join(tmpdir(), "yg-demo-"));
try {
  const sqlFile = join(folder, "reset.sql");
  writeFileSync(sqlFile, resetSql(sql), { mode: 0o600 });
  supabase("db", "query", `--remote=${PROJECT}`, "--file", sqlFile, "--yes");
  await uploadFiles(files);
  console.log(`Demo site reset: fresh data and ${files.length} sample files. Logins are in ${LOGINS}`);
} catch (error) {
  console.error(error.stderr || error.stdout || error.message);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true });
}
