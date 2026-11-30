import type { ExplainMode, ExplainRequest } from "@/lib/types";
import { baseName } from "@/lib/utils";

interface Finding {
  line: number;
  severity: "warning" | "info";
  message: string;
}

function cite(path: string, line: number): string {
  return `[${path}:${Math.max(1, line)}]`;
}

function symbolLine(request: ExplainRequest, name: string): number {
  const symbol = request.symbols.find((entry) => entry.name === name);
  return symbol?.startLine ?? 1;
}

function heuristicFindings(request: ExplainRequest): Finding[] {
  const findings: Finding[] = [];
  const lines = request.code.split("\n");

  lines.forEach((text, index) => {
    const line = index + 1;
    if (/\bTODO\b|\bFIXME\b|\bHACK\b/.test(text)) {
      findings.push({ line, severity: "info", message: "Unresolved engineering note in source." });
    }
    if (/(^|[^.\w])any([^.\w]|$)/.test(text) && /[:<]\s*any\b/.test(text)) {
      findings.push({ line, severity: "warning", message: "Explicit `any` weakens type safety at this boundary." });
    }
    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(text)) {
      findings.push({ line, severity: "warning", message: "Empty catch block silently swallows failures." });
    }
    if (/\bconsole\.(log|warn|debug)\b/.test(text)) {
      findings.push({ line, severity: "info", message: "Direct console output may bypass structured logging." });
    }
    if (/[^=!<>]==[^=]/.test(text)) {
      findings.push({ line, severity: "warning", message: "Loose equality can trigger implicit coercion." });
    }
    if (/\w+!\./.test(text) || /\)!\./.test(text)) {
      findings.push({ line, severity: "warning", message: "Non-null assertion bypasses null checking." });
    }
    if (/\bprocess\.env\.\w+/.test(text) && !/\?\?|\|\|/.test(text)) {
      findings.push({ line, severity: "info", message: "Environment variable is read without a fallback value." });
    }
  });

  return findings.slice(0, 8);
}

function dependencySection(request: ExplainRequest): string {
  const outgoing = request.imports.filter((entry) => !entry.isExternal);
  const external = request.imports.filter((entry) => entry.isExternal);
  const rows: string[] = [];

  if (outgoing.length > 0) {
    rows.push(
      ...outgoing.map(
        (entry) =>
          `- imports \`${entry.source}\`${entry.importedNames.length > 0 ? ` (${entry.importedNames.slice(0, 4).join(", ")})` : ""} ${cite(request.filePath, entry.line)}`,
      ),
    );
  }
  if (external.length > 0) {
    rows.push(
      ...external.map((entry) => `- external module \`${entry.source}\` ${cite(request.filePath, entry.line)}`),
    );
  }
  if (request.neighbors.length > 0) {
    rows.push(
      ...request.neighbors.map(
        (neighbor) =>
          `- ${neighbor.direction === "imports" ? "depends on" : "is consumed by"} \`${neighbor.path}\``,
      ),
    );
  }

  return rows.length > 0 ? rows.join("\n") : "_No dependencies were resolved for this file._";
}

function explainOverview(request: ExplainRequest): string {
  const symbols = request.symbols;
  const functions = symbols.filter((symbol) => symbol.kind === "function" || symbol.kind === "arrow-function");
  const types = symbols.filter((symbol) => ["class", "interface", "type", "enum"].includes(symbol.kind));
  const exported = symbols.filter((symbol) => symbol.exported);
  const primary = symbols[0];

  const lines: string[] = [
    `**${baseName(request.filePath)}** is a ${request.code.split("\n").length}-line module with ${symbols.length} indexed symbol${symbols.length === 1 ? "" : "s"} and ${request.imports.length} import${request.imports.length === 1 ? "" : "s"}.`,
    "",
    primary
      ? `The first anchor is \`${primary.name}\` (${primary.kind}) at ${cite(request.filePath, primary.startLine)}. The module organises ${functions.length} callable symbol${functions.length === 1 ? "" : "s"} and ${types.length} type declaration${types.length === 1 ? "" : "s"}.`
      : "No function, class or type declarations were detected by the AST indexer.",
  ];

  if (exported.length > 0) {
    lines.push(
      "",
      "**Public surface**",
      ...exported.slice(0, 8).map(
        (symbol) => `- \`${symbol.name}\` — ${symbol.kind}, ${cite(request.filePath, symbol.startLine)}`,
      ),
    );
  }

  lines.push("", "**Dependencies in context**", dependencySection(request));
  return lines.join("\n");
}

function traceDependencies(request: ExplainRequest): string {
  const sections: string[] = [
    `**Dependency trace for ${request.filePath}**`,
    "",
    "**Outgoing (1-hop)**",
    dependencySection(request),
  ];

  if (request.neighbors.length > 0) {
    sections.push(
      "",
      "**Reverse edges**",
      ...request.neighbors.map(
        (neighbor) =>
          `- \`${neighbor.path}\` ${neighbor.direction === "imported-by" ? "imports this file" : "is imported here"}`,
      ),
    );
  }

  const importsAt = request.imports.map((entry) => entry.line);
  sections.push(
    "",
    "**Resolution notes**",
    importsAt.length > 0
      ? `Import statements live at ${importsAt.slice(0, 6).map((line) => cite(request.filePath, line)).join(", ")}. Relative specifiers are resolved against the project file map; bare specifiers are treated as external packages and highlighted in amber.`
      : "This module has no import statements, so it sits at a graph root.",
  );

  return sections.join("\n");
}

function identifyBugs(request: ExplainRequest): string {
  const findings = heuristicFindings(request);
  const largeFile = request.code.split("\n").length > 400;

  const lines: string[] = [`**Heuristic review for ${baseName(request.filePath)}**`, ""];

  if (findings.length === 0) {
    lines.push(
      `No obvious risky patterns were detected in the deterministic scan. Manually verify error paths and async control flow around ${cite(request.filePath, 1)}.`,
    );
  } else {
    lines.push(
      ...findings.map(
        (finding) =>
          `- **${finding.severity === "warning" ? "Warning" : "Note"}** — ${finding.message} ${cite(request.filePath, finding.line)}`,
      ),
    );
  }

  if (largeFile) {
    lines.push(
      "",
      `This file is large (${request.code.split("\n").length} lines). Consider extracting cohesive units before adding more responsibilities.`,
    );
  }

  const cycleNeighbors = request.neighbors.filter((neighbor) => neighbor.direction === "imports");
  if (cycleNeighbors.length > 0) {
    lines.push(
      "",
      "Dependency edges can form cycles; the graph flags circular imports in amber. Validate that no module executes side effects at import time.",
    );
  }

  lines.push("", "_Static heuristics only — they do not replace tests or runtime analysis._");
  return lines.join("\n");
}

function summarizeExports(request: ExplainRequest): string {
  const exported = request.symbols.filter((symbol) => symbol.exported);
  if (exported.length === 0) {
    return `**No exported symbols** were detected in \`${request.filePath}\`. The module may expose its API via re-exports; check the import section around ${cite(request.filePath, 1)}.`;
  }

  const rows = exported.map((symbol) => {
    const role =
      symbol.kind === "function" || symbol.kind === "arrow-function"
        ? "callable"
        : symbol.kind === "const"
          ? "value"
          : "type";
    return `| \`${symbol.name}\` | ${symbol.kind} | ${role} | ${cite(request.filePath, symbol.startLine)} |`;
  });

  return [
    `**${exported.length} exported symbol${exported.length === 1 ? "" : "s"} in ${baseName(request.filePath)}**`,
    "",
    "| Symbol | Kind | Role | Location |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    exported.some((symbol) => symbol.kind === "interface" || symbol.kind === "type")
      ? "The module mixes runtime values with type-level contracts; consumers importing with `import type` avoid runtime coupling."
      : "All exports are runtime values, so consumers can tree-shake unused named imports.",
  ].join("\n");
}

export function explainDeterministically(request: ExplainRequest, mode: ExplainMode): string {
  switch (mode) {
    case "trace":
      return traceDependencies(request);
    case "bugs":
      return identifyBugs(request);
    case "exports":
      return summarizeExports(request);
    case "explain":
    case "custom":
    default:
      return explainOverview(request);
  }
}

export function buildPrompt(request: ExplainRequest, mode: ExplainMode): string {
  const symbolSummary = request.symbols
    .map((symbol) => `- ${symbol.kind} ${symbol.name} (lines ${symbol.startLine}-${symbol.endLine})`)
    .join("\n");
  const importSummary = request.imports
    .map((entry) => `- ${entry.source} (line ${entry.line})${entry.resolvedPath ? ` -> ${entry.resolvedPath}` : ""}`)
    .join("\n");
  const neighborSummary = request.neighbors
    .map((neighbor) => `- ${neighbor.path} (${neighbor.direction})`)
    .join("\n");

  return [
    "You are CodeLens AI, a precise codebase explanation assistant.",
    "Answer using only the supplied file context. Cite claims as [filePath:line].",
    "",
    `Task: ${mode}`,
    request.question ? `User question: ${request.question}` : "",
    "",
    `Active file: ${request.filePath}`,
    "Symbols:",
    symbolSummary || "- none",
    "Imports:",
    importSummary || "- none",
    "1-hop neighbors:",
    neighborSummary || "- none",
    "",
    "Source:",
    "```",
    request.code,
    "```",
  ]
    .filter(Boolean)
    .join("\n");
}

export function findSymbolCite(name: string, request: ExplainRequest): string {
  return cite(request.filePath, symbolLine(request, name));
}
