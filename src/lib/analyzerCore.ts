import {
  type AnalysisMetrics,
  type AnalysisResult,
  type DependencyEdge,
  type FileAnalysis,
  type ImportRecord,
  type SymbolInfo,
  type SymbolKind,
  type UsageRecord,
} from "@/lib/types";
import { baseName, languageFromPath } from "@/lib/utils";

const RESOLUTION_SUFFIXES = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  "/index.ts",
  "/index.tsx",
  "/index.js",
  "/index.jsx",
];

export interface RawSymbol {
  name: string;
  kind: SymbolKind;
  startLine: number;
  endLine: number;
  signature: string;
  exported: boolean;
}

export interface RawImport {
  source: string;
  importedNames: string[];
  isTypeOnly: boolean;
  line: number;
}

export interface RawFile {
  path: string;
  content: string;
  imports: RawImport[];
  symbols: RawSymbol[];
  exports: string[];
}

function normalize(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/");
}

export function dirNameOf(path: string): string {
  const normalized = normalize(path);
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "" : normalized.slice(0, index);
}

function joinPath(base: string, relative: string): string {
  const stack = base === "" ? [] : base.split("/");
  for (const segment of relative.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.join("/");
}

export function isRelativeSpecifier(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..";
}

/**
 * Resolve a relative specifier against the set of known project files.
 * Handles extensionless imports, `.js` -> `.ts` swaps and directory index files.
 */
export function resolveImportPath(
  fromPath: string,
  specifier: string,
  knownPaths: ReadonlySet<string>,
): string | null {
  if (!isRelativeSpecifier(specifier)) return null;

  const joined = joinPath(dirNameOf(fromPath), specifier);
  const candidates = [...RESOLUTION_SUFFIXES.map((suffix) => joined + suffix)];

  const extensionMatch = joined.match(/\.(js|jsx|mjs|cjs)$/);
  if (extensionMatch) {
    const stem = joined.slice(0, joined.length - extensionMatch[0].length);
    candidates.push(stem + ".ts", stem + ".tsx", stem);
  }

  return candidates.find((candidate) => knownPaths.has(candidate)) ?? null;
}

export function externalKey(specifier: string): string {
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return name ? `${scope}/${name}` : specifier;
  }
  return specifier.split("/")[0] ?? specifier;
}

/**
 * Tarjan's strongly connected components over internal file edges.
 * Every component bigger than one node (or a self-loop) marks its files as circular.
 */
export function findCircularFiles(edges: DependencyEdge[]): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.kind === "external") continue;
    const bucket = adjacency.get(edge.source) ?? [];
    bucket.push(edge.target);
    adjacency.set(edge.source, bucket);
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
  }

  let index = 0;
  const indices = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const circular = new Set<string>();

  const strongConnect = (node: string): void => {
    indices.set(node, index);
    lowLink.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);

    for (const next of adjacency.get(node) ?? []) {
      if (!indices.has(next)) {
        strongConnect(next);
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, lowLink.get(next) ?? 0));
      } else if (onStack.has(next)) {
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, indices.get(next) ?? 0));
      }
    }

    if (lowLink.get(node) === indices.get(node)) {
      const component: string[] = [];
      let member = stack.pop();
      while (member !== undefined) {
        onStack.delete(member);
        component.push(member);
        if (member === node) break;
        member = stack.pop();
      }
      const selfLoop = (adjacency.get(node) ?? []).includes(node);
      if (component.length > 1 || selfLoop) {
        component.forEach((path) => circular.add(path));
      }
    }
  };

  adjacency.forEach((_targets, node) => {
    if (!indices.has(node)) strongConnect(node);
  });

  return circular;
}

function collectUsages(files: RawFile[], symbolsByFile: Map<string, SymbolInfo[]>): Map<string, UsageRecord[]> {
  const definitions = new Map<string, SymbolInfo[]>();
  symbolsByFile.forEach((symbols) => {
    for (const symbol of symbols) {
      if (symbol.name.length < 2) continue;
      const bucket = definitions.get(symbol.name) ?? [];
      bucket.push(symbol);
      definitions.set(symbol.name, bucket);
    }
  });

  // Restrict to meaningful identifiers so the scan stays fast.
  const names = new Set(Array.from(definitions.keys()).filter((name) => name.length >= 3));
  const usages = new Map<string, UsageRecord[]>();
  const identifierPattern = /[A-Za-z_$][\w$]*/g;

  for (const file of files) {
    const records: UsageRecord[] = [];
    const lines = file.content.split("\n");
    const definitionLines = new Set((symbolsByFile.get(file.path) ?? []).map((symbol) => symbol.startLine));
    const importLines = new Set(file.imports.map((entry) => entry.line));

    lines.forEach((line, lineIndex) => {
      const lineNumber = lineIndex + 1;
      if (importLines.has(lineNumber)) return;
      const trimmed = line.trim();
      if (trimmed.startsWith("export {")) return;

      identifierPattern.lastIndex = 0;
      const seen = new Set<string>();
      let match: RegExpExecArray | null;
      while ((match = identifierPattern.exec(line)) !== null) {
        const name = match[0];
        if (!names.has(name) || seen.has(name)) continue;
        const buckets = definitions.get(name);
        if (!buckets) continue;

        const definition = buckets.find((candidate) => candidate.filePath !== file.path) ?? buckets[0];
        if (!definition) continue;
        if (definition.filePath === file.path && definitionLines.has(lineNumber)) continue;
        // Skip the declaration keyword line itself (name occurs in its own signature).
        if (definition.filePath === file.path && lineNumber >= definition.startLine && lineNumber <= definition.endLine) {
          continue;
        }

        seen.add(name);
        records.push({
          filePath: file.path,
          line: lineNumber,
          symbolName: name,
          definitionId: definition.id,
        });
      }
    });

    usages.set(file.path, records);
  }

  return usages;
}

export interface BuildAnalysisOptions {
  projectName: string;
  parser: AnalysisMetrics["parser"];
  indexingTimeMs: number;
}

export function buildAnalysis(rawFiles: RawFile[], options: BuildAnalysisOptions): AnalysisResult {
  const files = rawFiles
    .map((raw) => ({ ...raw, path: normalize(raw.path) }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const knownPaths = new Set(files.map((file) => file.path));
  const symbolsByFile = new Map<string, SymbolInfo[]>();
  const importsByFile = new Map<string, ImportRecord[]>();

  for (const file of files) {
    const symbols: SymbolInfo[] = file.symbols.map((symbol) => ({
      id: `${file.path}#${symbol.name}:${symbol.startLine}`,
      name: symbol.name,
      kind: symbol.kind,
      filePath: file.path,
      startLine: symbol.startLine,
      endLine: symbol.endLine,
      signature: symbol.signature,
      exported: symbol.exported,
    }));
    symbolsByFile.set(file.path, symbols);

    const imports: ImportRecord[] = file.imports.map((entry) => {
      const resolvedPath = resolveImportPath(file.path, entry.source, knownPaths);
      const external = !isRelativeSpecifier(entry.source);
      return {
        source: entry.source,
        resolvedPath,
        importedNames: entry.importedNames,
        isExternal: external,
        isTypeOnly: entry.isTypeOnly,
        line: entry.line,
      };
    });
    importsByFile.set(file.path, imports);
  }

  const edges: DependencyEdge[] = [];
  for (const file of files) {
    for (const entry of importsByFile.get(file.path) ?? []) {
      if (entry.isExternal) {
        const target = `external:${externalKey(entry.source)}`;
        edges.push({
          id: `${file.path}->${target}:${entry.source}`,
          source: file.path,
          target,
          kind: "external",
          specifier: entry.source,
          importedNames: entry.importedNames,
        });
      } else if (entry.resolvedPath) {
        edges.push({
          id: `${file.path}->${entry.resolvedPath}`,
          source: file.path,
          target: entry.resolvedPath,
          kind: "internal",
          specifier: entry.source,
          importedNames: entry.importedNames,
        });
      }
    }
  }

  const circularFiles = findCircularFiles(edges);
  for (const edge of edges) {
    if (edge.kind === "internal" && circularFiles.has(edge.source) && circularFiles.has(edge.target)) {
      edge.kind = "circular";
    }
  }

  const usages = collectUsages(files, symbolsByFile);

  const analyses: FileAnalysis[] = files.map((file) => {
    const language = languageFromPath(file.path) ?? "typescript";
    return {
      path: file.path,
      language,
      loc: file.content.split("\n").length,
      size: new TextEncoder().encode(file.content).length,
      imports: importsByFile.get(file.path) ?? [],
      exports: file.exports,
      symbols: symbolsByFile.get(file.path) ?? [],
      usages: usages.get(file.path) ?? [],
      inCycle: circularFiles.has(file.path),
    };
  });

  const metrics: AnalysisMetrics = {
    filesParsed: analyses.length,
    symbolCount: analyses.reduce((sum, file) => sum + file.symbols.length, 0),
    edgeCount: edges.length,
    internalEdgeCount: edges.filter((edge) => edge.kind !== "external").length,
    externalEdgeCount: edges.filter((edge) => edge.kind === "external").length,
    circularEdgeCount: edges.filter((edge) => edge.kind === "circular").length,
    indexingTimeMs: Math.max(1, Math.round(options.indexingTimeMs)),
    totalLoc: analyses.reduce((sum, file) => sum + file.loc, 0),
    parser: options.parser,
  };

  return {
    projectName: options.projectName,
    files: analyses,
    edges,
    metrics,
  };
}

export function buildFileMap(analysis: AnalysisResult): Map<string, FileAnalysis> {
  return new Map(analysis.files.map((file) => [file.path, file]));
}

export function incomingNeighbors(analysis: AnalysisResult, path: string): string[] {
  return Array.from(
    new Set(
      analysis.edges
        .filter((edge) => edge.target === path && edge.kind !== "external")
        .map((edge) => edge.source),
    ),
  );
}

export function outgoingNeighbors(analysis: AnalysisResult, path: string): string[] {
  return Array.from(
    new Set(
      analysis.edges
        .filter((edge) => edge.source === path && edge.kind !== "external")
        .map((edge) => edge.target),
    ),
  );
}

export function graphHitCount(analysis: AnalysisResult, path: string): number {
  return analysis.edges.filter(
    (edge) => edge.source === path || (edge.target === path && edge.kind !== "external"),
  ).length;
}

export function symbolLabel(symbol: SymbolInfo): string {
  return `${symbol.name} · ${symbol.kind}`;
}

export function shortFileLabel(path: string): string {
  return baseName(path);
}
