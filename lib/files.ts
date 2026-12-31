import { PDFDocument } from "pdf-lib";

export const PDF_MAX_BYTES = 3 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export type FileFormat = "pdf" | "image";
export type FileProblem = "file_missing" | "file_too_large" | "file_wrong_type" | "file_corrupt" | "file_encrypted";
export interface CheckedFile {
  mime: "application/pdf" | "image/jpeg" | "image/png";
  extension: "pdf" | "jpg" | "png";
  pages: number | null;
}

export class FileError extends Error {
  constructor(readonly problem: FileProblem) {
    super(problem);
  }
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** A complete PNG has a header chunk first and an end chunk last. */
function isWholePng(bytes: Uint8Array): boolean {
  const text = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4));
  return bytes.length > 45 && text(12) === "IHDR" && text(bytes.length - 8) === "IEND";
}

/** Some cameras add bytes after the end marker, so look for it near the end. */
function isWholeJpeg(bytes: Uint8Array): boolean {
  for (let index = bytes.length - 2; index > Math.max(3, bytes.length / 2); index--) {
    if (bytes[index] === 0xff && bytes[index + 1] === 0xd9) return true;
  }
  return false;
}

/** Decides from the bytes. The browser's file name and type are never trusted (FR-017). */
export async function checkFile(bytes: Uint8Array, format: FileFormat): Promise<CheckedFile> {
  if (bytes.length === 0) throw new FileError("file_missing");
  if (bytes.length > (format === "pdf" ? PDF_MAX_BYTES : IMAGE_MAX_BYTES)) throw new FileError("file_too_large");

  if (format === "image") {
    if (startsWith(bytes, PNG)) {
      if (!isWholePng(bytes)) throw new FileError("file_corrupt");
      return { mime: "image/png", extension: "png", pages: null };
    }
    if (startsWith(bytes, JPEG)) {
      if (!isWholeJpeg(bytes)) throw new FileError("file_corrupt");
      return { mime: "image/jpeg", extension: "jpg", pages: null };
    }
    throw new FileError("file_wrong_type");
  }

  if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) throw new FileError("file_wrong_type");
  let document: PDFDocument;
  let pages: number;
  try {
    document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: true });
    if (document.isEncrypted) throw new FileError("file_encrypted");
    pages = document.getPageCount();
  } catch (error) {
    throw error instanceof FileError ? error : new FileError("file_corrupt");
  }
  if (pages < 1) throw new FileError("file_corrupt");
  return { mime: "application/pdf", extension: "pdf", pages };
}

/** Keeps names readable but safe to store and show. */
export const cleanFilename = (name: string) =>
  name.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069/\\]/g, "").trim().slice(-150) || "file";
