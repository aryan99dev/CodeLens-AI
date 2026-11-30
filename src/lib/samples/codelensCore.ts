export const CODELENS_CORE_FILES: Record<string, string> = {
  "src/index.ts": `/**
 * codelens-core-engine
 * Static analysis primitives for the CodeLens workspace.
 */
export { Engine } from "./core/engine";
export { SourceParser, parseSource } from "./core/parser";
export { DependencyGraph } from "./core/graph";
export { Registry, registerBuiltins } from "./core/registry";
export { Emitter } from "./core/events";
export { SOURCE_EXTENSIONS, DEFAULT_ENGINE_OPTIONS } from "./config/defaults";
export type {
  EngineOptions,
  IndexReport,
  SourceFile,
  DependencyEdge,
  SymbolRecord,
} from "./types";

export const ENGINE_VERSION = "2.4.0";
`,

  "src/core/engine.ts": `import { SourceParser } from "./parser";
import { DependencyGraph } from "./graph";
import { Registry, registerBuiltins } from "./registry";
import { Emitter } from "./events";
import { createLogger } from "../utils/logger";
import { normalizePath } from "../utils/path";
import { DEFAULT_ENGINE_OPTIONS } from "../config/defaults";
import type { EngineOptions, IndexReport, SourceFile } from "../types";

const log = createLogger("engine");

export interface EngineState {
  ready: boolean;
  fileCount: number;
  lastIndexedAt: number | null;
}

export class Engine {
  private readonly parser: SourceParser;
  private readonly graph: DependencyGraph;
  private readonly registry: Registry;
  private readonly events: Emitter;
  private readonly options: EngineOptions;
  private state: EngineState = { ready: false, fileCount: 0, lastIndexedAt: null };

  constructor(options: Partial<EngineOptions> = {}) {
    this.options = { ...DEFAULT_ENGINE_OPTIONS, ...options };
    this.parser = new SourceParser(this.options.jsx);
    this.graph = new DependencyGraph();
    this.registry = new Registry();
    this.events = new Emitter();
  }

  async initialize(): Promise<void> {
    registerBuiltins(this.registry);
    await this.registry.warm();

    this.events.emit("engine:ready", { version: this.options.version });
    this.state.ready = true;
    log.info("engine initialized", { files: this.state.fileCount });
  }

  async indexFiles(files: SourceFile[]): Promise<IndexReport> {
    const startedAt = performance.now();
    const report: IndexReport = {
      parsed: 0,
      symbols: 0,
      edges: 0,
      durationMs: 0,
      errors: [],
    };

    for (const file of files) {
      const path = normalizePath(file.path);
      try {
        const parsed = this.parser.parse(path, file.content);
        const symbols = this.registry.registerSymbols(path, parsed.symbols);

        this.graph.addFile(path, parsed.imports);
        report.parsed += 1;
        report.symbols += symbols.length;
      } catch (error) {
        report.errors.push({
          path,
          message: error instanceof Error ? error.message : "unknown parse error",
        });
      }
    }

    for (const cycle of this.graph.findCycles()) {
      this.events.emit("graph:cycle", { files: cycle });
    }

    report.edges = this.graph.edgeCount();
    report.durationMs = performance.now() - startedAt;
    this.state.fileCount = report.parsed;
    this.state.lastIndexedAt = Date.now();

    log.info("index complete", report);
    return report;
  }

  getGraph(): DependencyGraph {
    return this.graph;
  }

  getRegistry(): Registry {
    return this.registry;
  }

  on(event: string, listener: (payload: unknown) => void): () => void {
    return this.events.on(event, listener);
  }

  getState(): EngineState {
    return { ...this.state };
  }
}

export async function createEngine(options?: Partial<EngineOptions>): Promise<Engine> {
  const engine = new Engine(options);
  await engine.initialize();
  return engine;
}
`,

  "src/core/parser.ts": `import { createLogger } from "../utils/logger";
import { normalizePath } from "../utils/path";
import type { ImportRecord, SymbolRecord } from "../types";

const log = createLogger("parser");

export interface ParseResult {
  path: string;
  imports: ImportRecord[];
  symbols: SymbolRecord[];
  exportedNames: string[];
  loc: number;
}

export class SourceParser {
  constructor(private readonly jsxEnabled: boolean = true) {}

  parse(path: string, source: string): ParseResult {
    const normalized = normalizePath(path);
    const imports = this.extractImports(source);
    const symbols = this.extractSymbols(source, normalized);

    log.debug("parsed file", { path: normalized, symbols: symbols.length });
    return {
      path: normalized,
      imports,
      symbols,
      exportedNames: symbols.filter((symbol) => symbol.exported).map((symbol) => symbol.name),
      loc: source.split("\\n").length,
    };
  }

  extractImports(source: string): ImportRecord[] {
    const records: ImportRecord[] = [];
    const pattern = /import\\s+(?:type\\s+)?(?:([\\w*{}\\s,]+?)\\s+from\\s+)?["']([^"']+)["']/g;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(source)) !== null) {
      const clause = match[1] ?? "";
      const names = clause
        .replace(/[{}*]/g, " ")
        .split(",")
        .map((part) => part.trim().split(/\\s+as\\s+/)[0] ?? "")
        .filter(Boolean);

      records.push({
        source: match[2],
        names,
        typeOnly: match[0].includes("import type"),
        line: source.slice(0, match.index).split("\\n").length,
      });
    }

    return records;
  }

  extractSymbols(source: string, path: string): SymbolRecord[] {
    const results: SymbolRecord[] = [];
    const lines = source.split("\\n");
    const pattern = /export\\s+(?:default\\s+)?(?:async\\s+)?(function|class|interface|const|type|enum)\\s+([A-Za-z0-9_$]+)/;

    lines.forEach((line, index) => {
      const match = pattern.exec(line);
      if (!match) return;

      const [, keyword, name] = match;
      results.push({
        path,
        name,
        kind: keyword === "const" ? "variable" : keyword,
        startLine: index + 1,
        endLine: index + 1,
        signature: line.trim().slice(0, 160),
        exported: true,
      });
    });

    return results;
  }
}

export function parseSource(path: string, source: string): ParseResult {
  return new SourceParser().parse(path, source);
}
`,

  "src/core/graph.ts": `import type { DependencyEdge, ImportRecord } from "../types";
import { baseName } from "../utils/path";

interface GraphNode {
  path: string;
  imports: ImportRecord[];
}

export class DependencyGraph {
  private readonly nodes = new Map<string, GraphNode>();

  addFile(path: string, imports: ImportRecord[]): void {
    this.nodes.set(path, { path, imports });
  }

  addEdge(edge: DependencyEdge): void {
    const node = this.nodes.get(edge.source);
    if (!node) return;
    node.imports.push({
      source: edge.target,
      names: edge.names,
      typeOnly: false,
      line: 0,
    });
  }

  getDependencies(path: string): string[] {
    const node = this.nodes.get(path);
    if (!node) return [];
    return node.imports.map((entry) => entry.source).filter((source) => this.nodes.has(source));
  }

  getDependents(path: string): string[] {
    const result: string[] = [];
    this.nodes.forEach((node) => {
      if (node.imports.some((entry) => entry.source === path)) {
        result.push(node.path);
      }
    });
    return result;
  }

  findCycles(): string[][] {
    const cycles: string[][] = [];
    const state = new Map<string, "visiting" | "done">();
    const stack: string[] = [];

    const visit = (path: string): void => {
      if (state.get(path) === "visiting") {
        const start = stack.indexOf(path);
        cycles.push(stack.slice(start));
        return;
      }
      if (state.get(path) === "done") return;

      state.set(path, "visiting");
      stack.push(path);
      for (const dependency of this.getDependencies(path)) {
        visit(dependency);
      }
      stack.pop();
      state.set(path, "done");
    };

    this.nodes.forEach((_, path) => visit(path));
    return cycles;
  }

  edgeCount(): number {
    let count = 0;
    this.nodes.forEach((node) => {
      count += node.imports.length;
    });
    return count;
  }

  toAdjacency(): Record<string, string[]> {
    const adjacency: Record<string, string[]> = {};
    this.nodes.forEach((node, path) => {
      adjacency[path] = this.getDependencies(path);
    });
    return adjacency;
  }

  inspect(path: string): string {
    return baseName(path);
  }
}
`,

  "src/core/registry.ts": `import { Engine } from "./engine";
import { createLogger } from "../utils/logger";
import type { RegistryEntry, SymbolRecord } from "../types";

const log = createLogger("registry");

export class Registry {
  private readonly entries = new Map<string, RegistryEntry>();
  private warmed = false;

  registerSymbols(path: string, symbols: SymbolRecord[]): SymbolRecord[] {
    symbols.forEach((symbol) => {
      const key = symbol.name + ":" + symbol.startLine;
      this.entries.set(key, { symbol, path, references: [] });
    });
    return symbols;
  }

  lookup(name: string): RegistryEntry | undefined {
    for (const entry of this.entries.values()) {
      if (entry.symbol.name === name) return entry;
    }
    return undefined;
  }

  recordReference(name: string, path: string): void {
    const entry = this.lookup(name);
    if (!entry) return;
    entry.references.push(path);
  }

  async warm(): Promise<void> {
    if (this.warmed) return;
    this.warmed = true;
    log.info("registry warmed", { entries: this.entries.size });
  }

  attachEngine(engine: Engine): void {
    engine.on("graph:cycle", (payload) => {
      log.warn("cycle detected during indexing", payload);
    });
  }

  size(): number {
    return this.entries.size;
  }
}

export function registerBuiltins(registry: Registry): void {
  const builtins = ["Array", "Promise", "Map", "Set", "Date"];
  builtins.forEach((name) => {
    registry.registerSymbols("builtin:globals", [
      {
        path: "builtin:globals",
        name,
        kind: "class",
        startLine: 1,
        endLine: 1,
        signature: "declare class " + name,
        exported: false,
      },
    ]);
  });
}
`,

  "src/core/events.ts": `type Listener = (payload: unknown) => void;

interface EventRecord {
  type: string;
  payload: unknown;
  timestamp: number;
}

export class Emitter {
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly history: EventRecord[] = [];

  on(type: string, listener: Listener): () => void {
    const bucket = this.listeners.get(type) ?? new Set<Listener>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
    return () => bucket.delete(listener);
  }

  emit(type: string, payload: unknown): void {
    this.history.push({ type, payload, timestamp: Date.now() });
    if (this.history.length > 200) this.history.shift();

    const bucket = this.listeners.get(type);
    bucket?.forEach((listener) => listener(payload));
  }

  replay(type: string): EventRecord[] {
    return this.history.filter((record) => record.type === type);
  }

  reset(): void {
    this.listeners.clear();
    this.history.length = 0;
  }
}
`,

  "src/config/defaults.ts": `import type { EngineOptions } from "../types";

export const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx"] as const;

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  jsx: true,
  version: "2.4.0",
  maxFileSizeKb: 512,
  followExternal: false,
  includeTests: true,
  concurrency: 4,
};

export const IGNORED_DIRECTORIES = [
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "coverage",
] as const;
`,

  "src/utils/path.ts": `const SEPARATORS = /\\\\/g;

export function normalizePath(path: string): string {
  return path.replace(SEPARATORS, "/").replace(/^\\.\\//, "").replace(/\\/+/g, "/");
}

export function baseName(path: string): string {
  const segments = normalizePath(path).split("/");
  return segments[segments.length - 1] ?? path;
}

export function dirName(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "." : normalized.slice(0, index);
}

export function resolveRelative(from: string, specifier: string): string {
  const baseSegments = dirName(from).split("/");
  const segments = specifier.split("/");
  const stack = [...baseSegments];

  for (const segment of segments) {
    if (segment === "." || segment === "") continue;
    if (segment === "..") {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  return normalizePath(stack.join("/"));
}

export function joinPath(...parts: string[]): string {
  return normalizePath(parts.filter(Boolean).join("/"));
}
`,

  "src/utils/logger.ts": `export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface Logger {
  debug: (message: string, meta?: unknown) => void;
  info: (message: string, meta?: unknown) => void;
  warn: (message: string, meta?: unknown) => void;
  error: (message: string, meta?: unknown) => void;
}

export function createLogger(namespace: string, level: LogLevel = "info"): Logger {
  const threshold = LEVEL_WEIGHT[level];

  const write = (entryLevel: LogLevel, message: string, meta?: unknown): void => {
    if (LEVEL_WEIGHT[entryLevel] < threshold) return;
    const stamp = new Date().toISOString();
    const prefix = "[" + stamp + "] [" + namespace + "] " + entryLevel.toUpperCase();
    if (meta === undefined) {
      console.log(prefix + " " + message);
    } else {
      console.log(prefix + " " + message, meta);
    }
  };

  return {
    debug: (message, meta) => write("debug", message, meta),
    info: (message, meta) => write("info", message, meta),
    warn: (message, meta) => write("warn", message, meta),
    error: (message, meta) => write("error", message, meta),
  };
}
`,

  "src/utils/format.ts": `export function formatDuration(ms: number): string {
  if (ms < 1) return "<1ms";
  if (ms < 1000) return Math.round(ms) + "ms";
  return (ms / 1000).toFixed(2) + "s";
}

export function formatCount(value: number): string {
  if (value < 1000) return String(value);
  if (value < 1000000) return (value / 1000).toFixed(1) + "k";
  return (value / 1000000).toFixed(1) + "m";
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, Math.max(0, max - 1)) + "…";
}

export function titleCase(value: string): string {
  return value.replace(/[-_]/g, " ").replace(/\\b\\w/g, (char) => char.toUpperCase());
}
`,

  "src/types/index.ts": `export type SymbolKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "variable";

export interface SourceFile {
  path: string;
  content: string;
  size?: number;
}

export interface ImportRecord {
  source: string;
  names: string[];
  typeOnly: boolean;
  line: number;
}

export interface SymbolRecord {
  path: string;
  name: string;
  kind: SymbolKind;
  startLine: number;
  endLine: number;
  signature: string;
  exported: boolean;
}

export interface DependencyEdge {
  source: string;
  target: string;
  kind: "internal" | "external" | "circular";
  names: string[];
}

export interface RegistryEntry {
  symbol: SymbolRecord;
  path: string;
  references: string[];
}

export interface EngineOptions {
  jsx: boolean;
  version: string;
  maxFileSizeKb: number;
  followExternal: boolean;
  includeTests: boolean;
  concurrency: number;
}

export interface IndexError {
  path: string;
  message: string;
}

export interface IndexReport {
  parsed: number;
  symbols: number;
  edges: number;
  durationMs: number;
  errors: IndexError[];
}
`,

  "src/cli/index.ts": `#!/usr/bin/env node
import { analyzeCommand } from "./commands/analyze";
import { createLogger } from "../utils/logger";
import { ENGINE_VERSION } from "../index";

const log = createLogger("cli");

const COMMANDS: Record<string, (args: string[]) => Promise<number>> = {
  analyze: analyzeCommand,
};

export async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  log.info("codelens-core-engine v" + ENGINE_VERSION);

  if (!command || command === "--help") {
    console.log("Usage: codelens <analyze|graph> [path]");
    process.exit(0);
  }

  const handler = COMMANDS[command];
  if (!handler) {
    log.error("unknown command: " + command);
    process.exit(1);
  }

  const exitCode = await handler(rest);
  process.exit(exitCode);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  log.error("fatal", error);
  process.exit(1);
});
`,

  "src/cli/commands/analyze.ts": `import { createEngine } from "../../core/engine";
import { loadWorkspace } from "../loadWorkspace";
import { formatDuration } from "../../utils/format";
import type { SourceFile } from "../../types";

export async function analyzeCommand(args: string[]): Promise<number> {
  const target = args[0] ?? ".";
  const files = await loadWorkspace(target);

  const engine = await createEngine({ concurrency: 8 });
  const report = await engine.indexFiles(files);

  console.log("Indexed " + report.parsed + " files in " + formatDuration(report.durationMs));
  console.log("Symbols: " + report.symbols + " | Edges: " + report.edges);

  if (report.errors.length > 0) {
    console.warn("Encountered " + report.errors.length + " parse errors");
    report.errors.forEach((error) => console.warn("  " + error.path + ": " + error.message));
    return 2;
  }

  return 0;
}

export function toSources(entries: string[][]): SourceFile[] {
  return entries.map(([path, content]) => ({ path, content }));
}
`,

  "src/cli/loadWorkspace.ts": `import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { SOURCE_EXTENSIONS, IGNORED_DIRECTORIES } from "../config/defaults";
import { normalizePath } from "../utils/path";
import type { SourceFile } from "../types";

export async function loadWorkspace(root: string): Promise<SourceFile[]> {
  const files: SourceFile[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRECTORIES.includes(entry.name as (typeof IGNORED_DIRECTORIES)[number])) {
        continue;
      }
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
        continue;
      }
      if (!SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) continue;

      const content = await readFile(absolute, "utf8");
      if (content.length > 512 * 1024) continue;
      files.push({ path: normalizePath(absolute.slice(root.length + 1)), content, size: content.length });
    }
  }

  await walk(root);
  return files;
}
`,
};

export const CODELENS_CORE_META = {
  id: "codelens-core-engine",
  name: "codelens-core-engine",
  description: "Static analysis primitives, graph resolution and CLI tooling for CodeLens.",
};
