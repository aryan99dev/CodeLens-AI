import { NextResponse } from "next/server";
import { analyzeWithTypeScript } from "@/lib/analyzer";
import { analyzeOnClient } from "@/lib/clientAnalyzer";
import { languageFromPath } from "@/lib/utils";
import type { SourceFileInput } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILES = 400;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_REQUEST_BYTES = 30 * 1024 * 1024;

interface AnalyzePayload {
  projectName?: unknown;
  files?: unknown;
}

function isSafePath(path: string): boolean {
  if (!path || path.length > 512 || path.includes("\0")) return false;
  if (path.startsWith("/") || path.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(path)) return false;
  return !path.replace(/\\/g, "/").split("/").some((segment) => segment === "..");
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: "Request body exceeds the 30 MB limit." }, { status: 413 });
  }

  let payload: AnalyzePayload;
  try {
    payload = (await request.json()) as AnalyzePayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(payload.files) || payload.files.length === 0) {
    return NextResponse.json({ error: "A non-empty `files` array is required." }, { status: 422 });
  }
  if (payload.files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `At most ${MAX_FILES} files can be analyzed per request.` },
      { status: 422 },
    );
  }

  const files: SourceFileInput[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;

  for (const entry of payload.files) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const path = typeof record.path === "string" ? record.path.replace(/\\/g, "/") : "";
    const content = typeof record.content === "string" ? record.content : "";

    if (!isSafePath(path) || !languageFromPath(path) || seen.has(path)) continue;
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > MAX_FILE_BYTES) continue;

    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json(
        { error: "Decompressed project exceeds the 25 MB safety limit." },
        { status: 413 },
      );
    }

    seen.add(path);
    files.push({ path, content });
  }

  if (files.length === 0) {
    return NextResponse.json({ error: "No indexable .ts/.tsx/.js/.jsx files supplied." }, { status: 422 });
  }

  const projectName =
    typeof payload.projectName === "string" && payload.projectName.length > 0
      ? payload.projectName.slice(0, 80)
      : "uploaded-repository";

  try {
    const analysis = analyzeWithTypeScript(files, projectName);
    return NextResponse.json(analysis);
  } catch {
    // The compiler API can fail on exotic syntax; the regex pipeline keeps the UX alive.
    const fallback = analyzeOnClient(files, projectName);
    return NextResponse.json(fallback, { headers: { "x-codelens-parser": "fallback" } });
  }
}
