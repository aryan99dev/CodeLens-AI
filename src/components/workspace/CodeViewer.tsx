"use client";

import { useEffect, useMemo, useRef } from "react";
import gsap from "gsap";
import { Code2, CornerDownRight, FileCode2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn, dirName, baseName } from "@/lib/utils";
import type { FileAnalysis, ImportRecord, SymbolInfo, SymbolKind } from "@/lib/types";

export interface CodeHighlight {
  line: number;
  endLine?: number;
  nonce: number;
}

interface Token {
  text: string;
  className: string;
}

const TOKEN_PATTERN = new RegExp(
  [
    "(\\/\\/.*$|\\/\\*[\\s\\S]*?\\*\\/)",
    "(`[^`]*`|\"[^\"]*\"|'[^']*')",
    "\\b(const|let|var|function|class|interface|type|enum|extends|implements|return|async|await|new|if|else|for|while|switch|case|break|try|catch|throw|typeof|instanceof|in|of|as|from|import|export|default|void|null|undefined|true|false|this|super|readonly|public|private|static|abstract|declare|namespace|yield)\\b",
    "\\b(\\d+(?:\\.\\d+)?)\\b",
    "\\b([A-Z][A-Za-z0-9_$]*)\\b",
  ].join("|"),
  "g",
);

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let lastIndex = 0;
  TOKEN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: text.slice(lastIndex, match.index), className: "token-plain" });
    }
    const value = match[0];
    let className = "token-plain";
    if (match[1]) className = "token-comment";
    else if (match[2]) className = "token-string";
    else if (match[3]) className = "token-keyword";
    else if (match[4]) className = "token-number";
    else if (match[5]) className = "token-type";
    tokens.push({ text: value, className });
    lastIndex = match.index + value.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ text: text.slice(lastIndex), className: "token-plain" });
  }

  return tokens;
}

const KIND_BADGE: Record<SymbolKind, string> = {
  function: "border-sky-400/25 bg-sky-400/10 text-sky-300",
  "arrow-function": "border-sky-400/25 bg-sky-400/10 text-sky-300",
  class: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  interface: "border-violet-400/25 bg-violet-400/10 text-violet-300",
  type: "border-violet-400/25 bg-violet-400/10 text-violet-300",
  enum: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  const: "border-zinc-500/30 bg-white/[0.04] text-zinc-400",
  method: "border-sky-400/25 bg-sky-400/10 text-sky-300",
};

function ImportedPathLink({
  entry,
  line,
  onOpenFile,
}: {
  entry: ImportRecord;
  line: string;
  onOpenFile: (path: string, line?: number) => void;
}) {
  const index = line.indexOf(entry.source);
  if (index === -1) {
    return <span className="token-plain">{line}</span>;
  }

  const before = line.slice(0, index);
  const after = line.slice(index + entry.source.length);
  const clickable = Boolean(entry.resolvedPath);

  return (
    <span className="token-plain">
      {before}
      {clickable ? (
        <button
          type="button"
          onClick={() => entry.resolvedPath && onOpenFile(entry.resolvedPath, 1)}
          className="code-import-link font-mono"
          title={`Open ${entry.resolvedPath}`}
        >
          {entry.source}
        </button>
      ) : (
        <span className="text-amber/90">{entry.source}</span>
      )}
      {after}
    </span>
  );
}

interface CodeViewerProps {
  file: FileAnalysis | null;
  source: string;
  highlight: CodeHighlight | null;
  selectedSymbol: SymbolInfo | null;
  onOpenFile: (path: string, line?: number) => void;
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onOpenSearch: () => void;
}

export function CodeViewer({
  file,
  source,
  highlight,
  selectedSymbol,
  onOpenFile,
  onSelectSymbol,
  onOpenSearch,
}: CodeViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => source.split(/\r?\n/), [source]);
  const tokenizedLines = useMemo(() => lines.map((line) => tokenize(line)), [lines]);
  const symbolsByStart = useMemo(() => {
    const map = new Map<number, SymbolInfo[]>();
    for (const symbol of file?.symbols ?? []) {
      const bucket = map.get(symbol.startLine) ?? [];
      bucket.push(symbol);
      map.set(symbol.startLine, bucket);
    }
    return map;
  }, [file]);
  const importsByLine = useMemo(() => {
    const map = new Map<number, ImportRecord>();
    for (const entry of file?.imports ?? []) map.set(entry.line, entry);
    return map;
  }, [file]);

  useEffect(() => {
    if (!highlight || !scrollRef.current) return;
    const container = scrollRef.current;
    const frame = requestAnimationFrame(() => {
      const element = container.querySelector<HTMLElement>(`[data-line="${highlight.line}"]`);
      if (!element) return;

      const top = element.offsetTop - container.clientHeight / 2 + element.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });

      gsap.killTweensOf(element);
      gsap.fromTo(
        element,
        {
          backgroundColor: "rgba(56, 189, 248, 0.30)",
          boxShadow: "inset 0 0 0 1px rgba(56, 189, 248, 0.55), 0 0 26px rgba(56, 189, 248, 0.18)",
        },
        {
          backgroundColor: "rgba(56, 189, 248, 0.05)",
          boxShadow: "inset 0 0 0 1px rgba(56, 189, 248, 0)",
          duration: 1.8,
          ease: "power2.out",
        },
      );
    });

    return () => cancelAnimationFrame(frame);
  }, [highlight]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [file?.path]);

  if (!file) {
    return (
      <div className="grid h-full place-items-center bg-[#0A0A0D] text-center">
        <div className="max-w-xs px-6">
          <FileCode2 className="mx-auto h-8 w-8 text-zinc-700" />
          <p className="mt-3 text-xs text-muted">Select a file from the explorer or dependency graph.</p>
          <Button variant="outline" size="sm" className="mt-4 gap-2" onClick={onOpenSearch}>
            <Search className="h-3.5 w-3.5" /> Find a symbol <Kbd>⌘K</Kbd>
          </Button>
        </div>
      </div>
    );
  }

  const rangeStart = selectedSymbol?.startLine ?? highlight?.line;
  const rangeEnd = selectedSymbol?.endLine ?? highlight?.endLine ?? rangeStart;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0A0A0D]">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-edge-soft bg-panel/60 px-3">
        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-accent" />
        <div className="flex min-w-0 items-baseline gap-1 font-mono text-[10px]">
          <span className="hidden truncate text-faint sm:inline">{dirName(file.path)}/</span>
          <span className="truncate text-ink">{baseName(file.path)}</span>
        </div>
        <Badge variant="outline" className="hidden sm:inline-flex">
          {file.language}
        </Badge>
        {file.inCycle && <Badge variant="amber">circular</Badge>}
        <div className="ml-auto flex items-center gap-2 font-mono text-[9px] text-faint">
          <span className="hidden sm:inline">{file.loc} lines</span>
          <span className="hidden text-edge sm:inline">·</span>
          <span>{file.symbols.length} symbols</span>
          {selectedSymbol && (
            <Badge variant="accent" className="ml-1">
              {selectedSymbol.name} · L{selectedSymbol.startLine}
            </Badge>
          )}
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} className="thin-scrollbar absolute inset-0 overflow-auto">
          <div className="min-w-max py-2 font-mono text-[11.5px]">
            {lines.map((line, index) => {
              const lineNumber = index + 1;
              const tokens = tokenizedLines[index] ?? [];
              const importEntry = importsByLine.get(lineNumber);
              const badges = symbolsByStart.get(lineNumber) ?? [];
              const active = highlight?.line === lineNumber;
              const inRange =
                rangeStart !== undefined &&
                rangeEnd !== undefined &&
                lineNumber >= rangeStart &&
                lineNumber <= rangeEnd &&
                (rangeEnd > rangeStart || Boolean(selectedSymbol));

              return (
                <div
                  key={lineNumber}
                  data-line={lineNumber}
                  data-active={active ? "true" : "false"}
                  data-in-range={inRange ? "true" : "false"}
                  className="code-line group px-0 pr-4"
                >
                  <span className="code-gutter font-mono text-[10px]">{lineNumber}</span>
                  <span className="flex min-w-0 items-start gap-2 whitespace-pre pl-3">
                    <span className="min-w-0">
                      {importEntry ? (
                        <ImportedPathLink entry={importEntry} line={line} onOpenFile={onOpenFile} />
                      ) : tokens.length === 0 ? (
                        <span>&nbsp;</span>
                      ) : (
                        tokens.map((token, tokenIndex) => (
                          <span key={tokenIndex} className={token.className}>
                            {token.text}
                          </span>
                        ))
                      )}
                    </span>
                    {badges.map((symbol) => (
                      <button
                        key={symbol.id}
                        type="button"
                        onClick={() => onSelectSymbol(symbol)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-[1px] text-[9px] leading-4 opacity-70 transition-opacity hover:opacity-100",
                          KIND_BADGE[symbol.kind],
                          selectedSymbol?.id === symbol.id && "opacity-100 ring-1 ring-accent/40",
                        )}
                        title={symbol.signature}
                      >
                        <CornerDownRight className="h-2.5 w-2.5" />
                        {symbol.name}
                      </button>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-2 right-3 hidden items-center gap-1 rounded border border-edge/70 bg-canvas/80 px-1.5 py-0.5 font-mono text-[9px] text-faint backdrop-blur sm:flex">
          <Code2 className="h-2.5 w-2.5" /> {file.language}
        </div>
      </div>
    </div>
  );
}
