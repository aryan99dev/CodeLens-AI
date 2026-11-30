import type { AnalysisResult, Project, SourceFileInput } from "@/lib/types";
import { buildFileMap } from "@/lib/analyzerCore";
import { analyzeOnClient } from "@/lib/clientAnalyzer";
import { isDesktopShell } from "@/lib/desktopExplainer";
import { SAMPLE_REPOSITORIES, getSampleRepository } from "@/lib/samples";

const sampleCache = new Map<string, Project>();

export function createProject(
  id: string,
  name: string,
  description: string,
  files: SourceFileInput[],
  analysis?: AnalysisResult,
): Project {
  const sources: Record<string, string> = {};
  for (const file of files) sources[file.path] = file.content;

  return {
    id,
    name,
    description,
    sources,
    analysis: analysis ?? analyzeOnClient(files, name),
  };
}

export function loadSampleProject(id: string): Project {
  const cached = sampleCache.get(id);
  if (cached) return cached;

  const sample = getSampleRepository(id) ?? SAMPLE_REPOSITORIES[0];
  if (!sample) throw new Error("No sample repositories are registered.");

  const project = createProject(sample.id, sample.name, sample.description, sample.files);
  sampleCache.set(sample.id, project);
  return project;
}

export function sampleCatalog(): Array<{ id: string; name: string; description: string }> {
  return SAMPLE_REPOSITORIES.map(({ id, name, description }) => ({ id, name, description }));
}

function isValidAnalysis(value: unknown): value is AnalysisResult {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    Array.isArray(record.files) &&
    Array.isArray(record.edges) &&
    typeof record.metrics === "object" &&
    record.metrics !== null &&
    typeof (record.metrics as Record<string, unknown>).filesParsed === "number"
  );
}

export interface UploadAnalysis {
  analysis: AnalysisResult;
  transport: "api" | "client";
}

function totalSourceBytes(files: SourceFileInput[]): number {
  let total = 0;
  for (const file of files) total += new TextEncoder().encode(file.content).length;
  return total;
}

export async function analyzeUploadedFiles(
  files: SourceFileInput[],
  projectName: string,
): Promise<UploadAnalysis> {
  // The static Tauri bundle has no /api/analyze route; parse in the webview.
  // Large uploads are also parsed locally so the request route's body caps and
  // JSON round-trip never become the bottleneck.
  const tooLargeForRoute =
    files.length > 400 || totalSourceBytes(files) > 8 * 1024 * 1024;
  if (isDesktopShell() || tooLargeForRoute) {
    return { analysis: analyzeOnClient(files, projectName), transport: "client" };
  }

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectName, files }),
    });

    if (response.ok) {
      const payload: unknown = await response.json();
      if (isValidAnalysis(payload)) {
        return { analysis: payload, transport: "api" };
      }
    }
  } catch {
    // Network/route failures fall through to the in-browser parser.
  }

  return { analysis: analyzeOnClient(files, projectName), transport: "client" };
}

export function preferredEntryFile(project: Project): string {
  const preferred = [
    "src/index.ts",
    "src/server.ts",
    "src/app/page.tsx",
    "src/main.ts",
    "src/core/engine.ts",
    "index.ts",
  ];
  const fileMap = buildFileMap(project.analysis);
  const match = preferred.find((path) => fileMap.has(path));
  if (match) return match;

  const files = [...project.analysis.files].sort((a, b) => b.symbols.length - a.symbols.length);
  return files[0]?.path ?? "";
}
