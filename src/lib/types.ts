export type SupportedLanguage = "typescript" | "tsx" | "javascript" | "jsx";

export type SymbolKind =
  | "function"
  | "arrow-function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "const"
  | "method";

export interface SymbolInfo {
  /** Stable identifier: `${filePath}#${name}:${startLine}` */
  id: string;
  name: string;
  kind: SymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  signature: string;
  exported: boolean;
}

export interface ImportRecord {
  /** Raw module specifier, e.g. "./parser" or "react". */
  source: string;
  /** Resolved internal file path, or null for external/ unresolved modules. */
  resolvedPath: string | null;
  importedNames: string[];
  isExternal: boolean;
  isTypeOnly: boolean;
  line: number;
}

export interface DependencyEdge {
  id: string;
  source: string;
  target: string;
  kind: "internal" | "external" | "circular";
  specifier: string;
  importedNames: string[];
}

export interface UsageRecord {
  filePath: string;
  line: number;
  symbolName: string;
  /** Best-effort definition id when the origin can be resolved. */
  definitionId: string | null;
}

export interface FileAnalysis {
  path: string;
  language: SupportedLanguage;
  loc: number;
  size: number;
  imports: ImportRecord[];
  exports: string[];
  symbols: SymbolInfo[];
  usages: UsageRecord[];
  /** True when the file participates in at least one import cycle. */
  inCycle: boolean;
}

export interface AnalysisMetrics {
  filesParsed: number;
  symbolCount: number;
  edgeCount: number;
  internalEdgeCount: number;
  externalEdgeCount: number;
  circularEdgeCount: number;
  indexingTimeMs: number;
  totalLoc: number;
  parser: "typescript-compiler-api" | "client-regex-fallback";
}

export interface AnalysisResult {
  projectName: string;
  files: FileAnalysis[];
  edges: DependencyEdge[];
  metrics: AnalysisMetrics;
}

export interface SourceFileInput {
  path: string;
  content: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  analysis: AnalysisResult;
  /** Full source content keyed by normalized file path. */
  sources: Record<string, string>;
}

export type ViewMode = "split" | "graph" | "code";

export type GraphLayoutMode = "hierarchical" | "radial";

export type ExplainMode = "explain" | "trace" | "bugs" | "exports" | "custom";

export interface ExplainRequest {
  filePath: string;
  question: string;
  mode: ExplainMode;
  code: string;
  symbols: SymbolInfo[];
  imports: ImportRecord[];
  neighbors: Array<{ path: string; direction: "imports" | "imported-by" }>;
}

export interface ExplainResponse {
  answer: string;
  provider: "ollama" | "openai-compatible" | "deterministic-ast";
  model: string | null;
  elapsedMs: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider?: ExplainResponse["provider"];
  pending?: boolean;
}
