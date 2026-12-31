import { randomUUID } from "node:crypto";
import { getStorageEnv } from "@/lib/env";
import { sha256Bytes } from "@/lib/hash";
import { checkFile, cleanFilename, FileError, type CheckedFile, type FileFormat } from "@/lib/files";

const LINK_SECONDS = 300;

async function request(path: string, init: RequestInit): Promise<Response> {
  const env = getStorageEnv();
  const response = await fetch(`${env.SUPABASE_URL}/storage/v1${path}`, {
    ...init,
    headers: { ...init.headers, apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
  });
  if (!response.ok) throw new Error(`Storage answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export interface StoredFile extends CheckedFile {
  bucket: string;
  path: string;
  filename: string;
  size: number;
  sha256: string;
}

/** Checks a file, then stores it under a random name inside `folder` (FR-018). */
export async function storeFile(file: File | undefined, format: FileFormat, folder: string): Promise<StoredFile> {
  if (!file) throw new FileError("file_missing");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = await checkFile(bytes, format);
  const bucket = getStorageEnv().SUPABASE_STORAGE_BUCKET;
  const path = `${folder}/${randomUUID()}.${checked.extension}`;
  await request(`/object/${bucket}/${encodePath(path)}`, { method: "POST", body: bytes, headers: { "Content-Type": checked.mime } });
  return { ...checked, bucket, path, filename: cleanFilename(file.name), size: bytes.length, sha256: sha256Bytes(bytes) };
}

export async function removeFiles(bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await request(`/object/${bucket}`, {
    method: "DELETE", body: JSON.stringify({ prefixes: paths }), headers: { "Content-Type": "application/json" },
  });
}

/** A link that works for 5 minutes. Only call it with a path from `resolve_file` (NFR-004). */
export async function signedUrl(bucket: string, path: string, filename: string, download: boolean): Promise<string> {
  const response = await request(`/object/sign/${bucket}/${encodePath(path)}`, {
    method: "POST", body: JSON.stringify({ expiresIn: LINK_SECONDS }), headers: { "Content-Type": "application/json" },
  });
  const { signedURL } = (await response.json()) as { signedURL: string };
  const suffix = download ? `&download=${encodeURIComponent(filename)}` : "";
  return `${getStorageEnv().SUPABASE_URL}/storage/v1${signedURL}${suffix}`;
}
