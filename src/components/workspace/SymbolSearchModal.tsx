"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import {
  ArrowUpRight,
  Box,
  Code2,
  FileCode2,
  Hash,
  Layers,
  Search,
  Type as TypeIcon,
  Variable,
  Zap,
} from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import type { AnalysisResult, SymbolInfo, SymbolKind, UsageRecord } from "@/lib/types";

const KIND_ICON: Record<SymbolKind, typeof Code2> = {
  function: Code2,
  "arrow-function": Zap,
  class: Box,
  interface: Layers,
  type: TypeIcon,
  enum: Hash,
  const: Variable,
  method: Code2,
};

type SearchResult =
  | { type: "symbol"; symbol: SymbolInfo }
  | { type: "usage"; usage: UsageRecord }
  | { type: "file"; path: string; symbolCount: number };

interface SymbolSearchModalProps {
  open: boolean;
  analysis: AnalysisResult;
  onClose: () => void;
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onOpenFile: (path: string, line?: number) => void;
}

export function SymbolSearchModal({
  open,
  analysis,
  onClose,
  onSelectSymbol,
  onOpenFile,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    if (panelRef.current) {
      gsap.fromTo(
        panelRef.current,
        { opacity: 0, y: -10, scale: 0.985 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: "power3.out" },
      );
    }
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const results = useMemo<SearchResult[]>(() => {
    const needle = query.trim().toLowerCase();
    const allFiles = analysis.files;

    if (!needle) {
      const exported = allFiles
        .flatMap((file) => file.symbols)
        .filter((symbol) => symbol.exported)
        .slice(0, 8);
      return [
        ...exported.map((symbol) => ({ type: "symbol" as const, symbol })),
        ...allFiles.slice(0, 8).map((file) => ({
          type: "file" as const,
          path: file.path,
          symbolCount: file.symbols.length,
        })),
      ];
    }

    const symbolMatches = allFiles
      .flatMap((file) => file.symbols)
      .filter(
        (symbol) =>
          symbol.name.toLowerCase().includes(needle) || symbol.filePath.toLowerCase().includes(needle),
      )
      .sort((left, right) => {
        const leftStarts = left.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const rightStarts = right.name.toLowerCase().startsWith(needle) ? 0 : 1;
        if (leftStarts !== rightStarts) return leftStarts - rightStarts;
        return left.name.length - right.name.length;
      })
      .slice(0, 30)
      .map((symbol) => ({ type: "symbol" as const, symbol }));

    const usageMatches = allFiles
      .flatMap((file) => file.usages)
      .filter(
        (usage) =>
          usage.symbolName.toLowerCase().includes(needle) ||
          usage.filePath.toLowerCase().includes(needle),
      )
      .slice(0, 20)
      .map((usage) => ({ type: "usage" as const, usage }));

    const fileMatches = allFiles
      .filter((file) => file.path.toLowerCase().includes(needle))
      .slice(0, 10)
      .map((file) => ({ type: "file" as const, path: file.path, symbolCount: file.symbols.length }));

    return [...symbolMatches, ...usageMatches, ...fileMatches];
  }, [analysis.files, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.querySelector<HTMLElement>(`[data-index="${cursor}"]`);
    item?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  if (!open) return null;

  const choose = (result: SearchResult | undefined): void => {
    if (!result) return;
    if (result.type === "symbol") onSelectSymbol(result.symbol);
    else if (result.type === "usage") onOpenFile(result.usage.filePath, result.usage.line);
    else onOpenFile(result.path, 1);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Search symbols">
      <button
        type="button"
        aria-label="Close search"
        className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className="relative w-full max-w-[620px] overflow-hidden rounded-xl border border-edge bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.65)]"
      >
        <div className="flex h-12 items-center gap-2.5 border-b border-edge px-3.5">
          <Search className="h-4 w-4 shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setCursor((previous) => Math.min(previous + 1, results.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setCursor((previous) => Math.max(previous - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(results[cursor]);
              } else if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              }
            }}
            placeholder={`Search ${analysis.files.length} files · ${analysis.metrics.symbolCount} symbols…`}
            className="h-full flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
            aria-label="Search query"
          />
          <Kbd>esc</Kbd>
        </div>

        <div ref={listRef} className="thin-scrollbar max-h-[52vh] overflow-y-auto py-1.5">
          {results.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-faint">
              No symbols or files match “{query}”.
            </p>
          ) : (
            results.map((result, index) => {
              const active = index === cursor;
              if (result.type === "symbol") {
                const Icon = KIND_ICON[result.symbol.kind];
                return (
                  <button
                    key={`symbol:${result.symbol.id}`}
                    type="button"
                    data-index={index}
                    onMouseEnter={() => setCursor(index)}
                    onClick={() => choose(result)}
                    className={cn(
                      "mx-1.5 flex w-[calc(100%-12px)] items-center gap-2.5 rounded-md px-2.5 py-2 text-left",
                      active ? "bg-accent/10" : "hover:bg-white/[0.03]",
                    )}
                  >
                    <Icon className={cn("h-3.5 w-3.5 shrink-0", active ? "text-accent" : "text-faint")} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn("truncate font-mono text-[11.5px]", active ? "text-ink" : "text-zinc-300")}>
                          {result.symbol.name}
                        </span>
                        <span className="font-mono text-[9px] text-faint">{result.symbol.kind}</span>
                      </span>
                      <span className="block truncate font-mono text-[9.5px] text-faint">
                        {result.symbol.filePath}:{result.symbol.startLine}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-faint">L{result.symbol.startLine}</span>
                  </button>
                );
              }

              if (result.type === "usage") {
                return (
                  <button
                    key={`usage:${result.usage.filePath}:${result.usage.line}:${result.usage.symbolName}`}
                    type="button"
                    data-index={index}
                    onMouseEnter={() => setCursor(index)}
                    onClick={() => choose(result)}
                    className={cn(
                      "mx-1.5 flex w-[calc(100%-12px)] items-center gap-2.5 rounded-md px-2.5 py-2 text-left",
                      active ? "bg-accent/10" : "hover:bg-white/[0.03]",
                    )}
                  >
                    <ArrowUpRight className={cn("h-3.5 w-3.5 shrink-0", active ? "text-accent" : "text-emerald/70")} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn("truncate font-mono text-[11.5px]", active ? "text-ink" : "text-zinc-300")}>
                          {result.usage.symbolName}
                        </span>
                        <span className="rounded border border-emerald/20 bg-emerald/10 px-1 font-mono text-[8.5px] text-emerald/80">
                          usage
                        </span>
                      </span>
                      <span className="block truncate font-mono text-[9.5px] text-faint">
                        {result.usage.filePath}:{result.usage.line}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-faint">L{result.usage.line}</span>
                  </button>
                );
              }

              return (
                <button
                  key={`file:${result.path}`}
                  type="button"
                  data-index={index}
                  onMouseEnter={() => setCursor(index)}
                  onClick={() => choose(result)}
                  className={cn(
                    "mx-1.5 flex w-[calc(100%-12px)] items-center gap-2.5 rounded-md px-2.5 py-2 text-left",
                    active ? "bg-accent/10" : "hover:bg-white/[0.03]",
                  )}
                >
                  <FileCode2 className={cn("h-3.5 w-3.5 shrink-0", active ? "text-accent" : "text-sky-400/70")} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-300">
                    {result.path}
                  </span>
                  <span className="shrink-0 font-mono text-[9px] text-faint">{result.symbolCount} sym</span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-edge bg-[#0C0C0F] px-3.5 py-2 font-mono text-[9px] text-faint">
          <span className="flex items-center gap-1">
            <Kbd>↑</Kbd><Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> open
          </span>
          <span className="ml-auto flex items-center gap-1">
            <Kbd>esc</Kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
