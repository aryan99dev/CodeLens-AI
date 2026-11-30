import type { AnalysisResult, SourceFileInput, SymbolKind } from "@/lib/types";
import { buildAnalysis, type RawFile, type RawImport, type RawSymbol } from "@/lib/analyzerCore";

const IMPORT_FROM = /^\s*import\s+(?:type\s+)?(.+?)\s+from\s+["']([^"']+)["']/;
const IMPORT_SIDE_EFFECT = /^\s*import\s+["']([^"']+)["']/;
const EXPORT_FROM = /^\s*export\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\s+["']([^"']+)["']/;
const EXPORT_LIST = /^\s*export\s+(?:type\s+)?\{([^}]*)\}/;
const FUNCTION_DECL = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/;
const CLASS_DECL = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/;
const INTERFACE_DECL = /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/;
const TYPE_DECL = /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/;
const ENUM_DECL = /^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/;
const VARIABLE_DECL = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/;
const ARROW_HINT = /=>/;

function extractImportedNames(clause: string): string[] {
  const names: string[] = [];
  const named = clause.match(/\{([^}]*)\}/);
  if (named?.[1]) {
    named[1]
      .split(",")
      .map((part) => part.trim().split(/\s+as\s+/)[0] ?? "")
      .filter(Boolean)
      .forEach((name) => names.push(name));
  }

  const withoutNamed = clause.replace(/\{[^}]*\}/g, "").replace(/^\s*,|,\s*$/g, "");
  withoutNamed
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith("*"))
    .forEach((part) => names.push(part.split(/\s+/)[0] ?? part));

  const namespace = clause.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
  if (namespace?.[1]) names.push("*" + namespace[1]);

  return names.filter(Boolean);
}

function braceBalance(line: string): number {
  let balance = 0;
  let inString: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const previous = line[index - 1];
    if (inString) {
      if (char === inString && previous !== "\\") inString = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      inString = char;
      continue;
    }
    if (char === "/" && line[index + 1] === "/") break;
    if (char === "{") balance += 1;
    if (char === "}") balance -= 1;
  }
  return balance;
}

function findEndLine(lines: string[], startIndex: number): number {
  let balance = 0;
  let opened = false;
  const limit = Math.min(lines.length, startIndex + 220);

  for (let index = startIndex; index < limit; index += 1) {
    const line = lines[index] ?? "";
    const delta = braceBalance(line);
    if (delta > 0) opened = true;
    balance += delta;
    if (opened && balance <= 0) return index + 1;
  }

  return Math.min(lines.length, startIndex + 1);
}

function collectExportedNames(lines: string[]): Set<string> {
  const names = new Set<string>();
  for (const line of lines) {
    const list = EXPORT_LIST.exec(line);
    if (list?.[1]) {
      list[1]
        .split(",")
        .map((part) => part.trim().split(/\s+as\s+/).pop() ?? "")
        .filter(Boolean)
        .forEach((name) => names.add(name));
    }
    if (/\bexport\s+default\b/.test(line)) names.add("default");
    const declaration = [
      FUNCTION_DECL,
      CLASS_DECL,
      INTERFACE_DECL,
      TYPE_DECL,
      ENUM_DECL,
      VARIABLE_DECL,
    ]
      .map((pattern) => pattern.exec(line))
      .find((match) => match !== null);
    if (declaration?.[1] && /^\s*export\b/.test(line)) names.add(declaration[1]);
  }
  return names;
}

function collectSymbols(lines: string[], exportedNames: Set<string>): RawSymbol[] {
  const symbols: RawSymbol[] = [];
  const seen = new Set<string>();

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;

    const declaration =
      FUNCTION_DECL.exec(line) ??
      CLASS_DECL.exec(line) ??
      INTERFACE_DECL.exec(line) ??
      TYPE_DECL.exec(line) ??
      ENUM_DECL.exec(line) ??
      VARIABLE_DECL.exec(line);
    if (!declaration?.[1]) return;

    const name = declaration[1];
    const key = `${name}:${index + 1}`;
    if (seen.has(key)) return;
    seen.add(key);

    let kind: SymbolKind = "const";
    if (FUNCTION_DECL.test(line)) kind = "function";
    else if (CLASS_DECL.test(line)) kind = "class";
    else if (INTERFACE_DECL.test(line)) kind = "interface";
    else if (TYPE_DECL.test(line)) kind = "type";
    else if (ENUM_DECL.test(line)) kind = "enum";
    else if (VARIABLE_DECL.test(line)) kind = ARROW_HINT.test(line) ? "arrow-function" : "const";

    const startLine = index + 1;
    symbols.push({
      name,
      kind,
      startLine,
      endLine: findEndLine(lines, index),
      signature: trimmed.length > 150 ? `${trimmed.slice(0, 147)}...` : trimmed,
      exported: exportedNames.has(name) || /^\s*export\b/.test(line),
    });
  });

  return symbols;
}

function collectImports(lines: string[]): RawImport[] {
  const imports: RawImport[] = [];

  lines.forEach((line, index) => {
    const from = IMPORT_FROM.exec(line);
    if (from?.[1] && from[2]) {
      imports.push({
        source: from[2],
        importedNames: extractImportedNames(from[1]),
        isTypeOnly: /^\s*import\s+type\b/.test(line),
        line: index + 1,
      });
      return;
    }

    const reExport = EXPORT_FROM.exec(line);
    if (reExport?.[1]) {
      const list = EXPORT_LIST.exec(line);
      imports.push({
        source: reExport[1],
        importedNames: list?.[1]
          ? list[1]
              .split(",")
              .map((part) => part.trim().split(/\s+as\s+/)[0] ?? "")
              .filter(Boolean)
          : [],
        isTypeOnly: /^\s*export\s+type\b/.test(line),
        line: index + 1,
      });
      return;
    }

    const sideEffect = IMPORT_SIDE_EFFECT.exec(line);
    if (sideEffect?.[1]) {
      imports.push({ source: sideEffect[1], importedNames: [], isTypeOnly: false, line: index + 1 });
    }
  });

  return imports;
}

export function analyzeOnClient(inputs: SourceFileInput[], projectName: string): AnalysisResult {
  const startedAt = Date.now();
  const rawFiles: RawFile[] = inputs.map((input) => {
    const lines = input.content.split(/\r?\n/);
    const exportedNames = collectExportedNames(lines);
    return {
      path: input.path,
      content: input.content,
      imports: collectImports(lines),
      symbols: collectSymbols(lines, exportedNames),
      exports: Array.from(exportedNames).sort(),
    };
  });

  return buildAnalysis(rawFiles, {
    projectName,
    parser: "client-regex-fallback",
    indexingTimeMs: Date.now() - startedAt,
  });
}
