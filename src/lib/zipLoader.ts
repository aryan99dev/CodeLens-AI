import JSZip from "jszip";
import type { SourceFileInput } from "@/lib/types";
import { languageFromPath } from "@/lib/utils";

export const MAX_ZIP_BYTES = 25 * 1024 * 1024;
export const MAX_DECOMPRESSED_BYTES = 25 * 1024 * 1024;
export const MAX_INDEXED_FILES = 400;
export const MAX_FILE_BYTES = 512 * 1024;

const IGNORED_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "coverage",
  ".turbo",
  ".cache",
  "vendor",
]);

const IGNORED_FILE_PATTERNS = [
  /\.min\.(js|ts)$/i,
  /\.map$/i,
  /\.d\.ts$/i,
  /(^|\/)package-lock\.json$/i,
  /(^|\/)yarn\.lock$/i,
  /(^|\/)pnpm-lock\.yaml$/i,
];

export interface ZipIngestionResult {
  files: SourceFileInput[];
  projectName: string;
  skipped: number;
  rejected: string[];
  decompressedBytes: number;
}

export class ZipIngestionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipIngestionError";
  }
}

/** Reject traversal, absolute paths, control chars and Windows drive letters. */
export function isSafeEntryPath(path: string): boolean {
  if (!path || path.length > 512) return false;
  if (path.includes("\0")) return false;
  if (path.startsWith("/") || path.startsWith("\\")) return false;
  if (/^[a-zA-Z]:[\\/]/.test(path)) return false;

  const normalized = path.replace(/\\/g, "/");
  if (normalized.split("/").some((segment) => segment === "..")) return false;
  if (normalized.includes("//")) return false;
  return true;
}

function shouldIgnorePath(path: string): boolean {
  const segments = path.toLowerCase().split("/");
  if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) return true;
  return IGNORED_FILE_PATTERNS.some((pattern) => pattern.test(path));
}

function looksBinary(content: string): boolean {
  const sample = content.slice(0, 1024);
  for (let index = 0; index < sample.length; index += 1) {
    if (sample.charCodeAt(index) === 0) return true;
  }
  return false;
}

function stripCommonRoot(paths: string[]): string {
  if (paths.length === 0) return "";
  const split = paths.map((path) => path.split("/"));
  const [first, ...rest] = split;
  if (!first || first.length < 2) return "";

  const candidate = first[0];
  const shared = rest.every((segments) => segments.length > 1 && segments[0] === candidate);
  return shared ? `${candidate}/` : "";
}

function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/\.zip$/i, "")
      .replace(/[^a-zA-Z0-9-_ ]/g, "")
      .trim()
      .slice(0, 60) || "uploaded-repository"
  );
}

export async function ingestZipArchive(file: File): Promise<ZipIngestionResult> {
  if (!/\.zip$/i.test(file.name) && file.type !== "application/zip" && file.type !== "application/x-zip-compressed") {
    throw new ZipIngestionError("Only .zip archives are supported.");
  }
  if (file.size > MAX_ZIP_BYTES) {
    throw new ZipIngestionError("Archive exceeds the 25 MB upload limit.");
  }

  let archive: JSZip;
  try {
    archive = await JSZip.loadAsync(file, { createFolders: false });
  } catch {
    throw new ZipIngestionError("The archive could not be opened. It may be corrupted or encrypted.");
  }

  const rejected: string[] = [];
  let skippedBeforeRead = 0;
  const candidates: Array<{ entry: JSZip.JSZipObject; path: string }> = [];

  archive.forEach((rawPath, entry) => {
    if (entry.dir) return;

    if (!isSafeEntryPath(rawPath)) {
      rejected.push(rawPath);
      return;
    }
    const path = rawPath.replace(/\\/g, "/");
    if (shouldIgnorePath(path)) return;

    const language = languageFromPath(path);
    if (!language) return;

    // JSZip keeps the declared uncompressed size internally; reject zip bombs
    // before materialising an entry that is obviously too large.
    const internal = entry as unknown as { _data?: { uncompressedSize?: number } };
    const declaredSize =
      typeof internal._data?.uncompressedSize === "number" ? internal._data.uncompressedSize : null;
    if (declaredSize !== null && declaredSize > MAX_FILE_BYTES) {
      skippedBeforeRead += 1;
      return;
    }

    candidates.push({ entry, path });
  });

  if (candidates.length === 0) {
    throw new ZipIngestionError(
      "No indexable source files (.ts, .tsx, .js, .jsx) were found. Ignored folders include node_modules, .git, dist and .next.",
    );
  }

  const commonRoot = stripCommonRoot(candidates.map((candidate) => candidate.path));
  const files: SourceFileInput[] = [];
  let decompressedBytes = 0;
  let skipped = skippedBeforeRead;

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (!candidate) continue;
    if (files.length >= MAX_INDEXED_FILES) {
      skipped += candidates.length - index;
      break;
    }

    const content = await candidate.entry.async("string");
    const bytes = new TextEncoder().encode(content).length;
    decompressedBytes += bytes;

    if (decompressedBytes > MAX_DECOMPRESSED_BYTES) {
      throw new ZipIngestionError("Decompressed archive exceeds the 25 MB safety limit.");
    }
    if (bytes > MAX_FILE_BYTES || looksBinary(content)) {
      skipped += 1;
      continue;
    }

    const normalizedPath = commonRoot && candidate.path.startsWith(commonRoot)
      ? candidate.path.slice(commonRoot.length)
      : candidate.path;

    if (!normalizedPath || !isSafeEntryPath(normalizedPath)) {
      skipped += 1;
      continue;
    }

    files.push({ path: normalizedPath, content });
  }

  if (files.length === 0) {
    throw new ZipIngestionError("All source files were rejected by the ingestion safeguards.");
  }

  return {
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
    projectName: sanitizeFileName(file.name),
    skipped,
    rejected,
    decompressedBytes,
  };
}

export async function sampleFilesToZip(files: SourceFileInput[]): Promise<Blob> {
  const archive = new JSZip();
  files.forEach((file) => archive.file(file.path, file.content));
  return archive.generateAsync({ type: "blob", compression: "DEFLATE" });
}
