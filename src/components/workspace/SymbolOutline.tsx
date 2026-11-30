"use client";

import {
  ArrowUpRight,
  Box,
  Code2,
  Hash,
  Layers,
  Link2,
  Type as TypeIcon,
  Variable,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { FileAnalysis, SymbolInfo, SymbolKind } from "@/lib/types";

const KIND_META: Record<SymbolKind, { icon: typeof Code2; className: string; label: string }> = {
  function: { icon: Code2, className: "text-sky-300", label: "fn" },
  "arrow-function": { icon: Zap, className: "text-sky-400", label: "arrow" },
  class: { icon: Box, className: "text-amber-300", label: "class" },
  interface: { icon: Layers, className: "text-violet-300", label: "interface" },
  type: { icon: TypeIcon, className: "text-violet-400", label: "type" },
  enum: { icon: Hash, className: "text-emerald-300", label: "enum" },
  const: { icon: Variable, className: "text-muted", label: "const" },
  method: { icon: Code2, className: "text-muted", label: "method" },
};

interface SymbolOutlineProps {
  file: FileAnalysis | null;
  activeSymbolId: string | null;
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onOpenFile: (path: string, line?: number) => void;
}

export function SymbolOutline({ file, activeSymbolId, onSelectSymbol, onOpenFile }: SymbolOutlineProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-edge-soft px-3">
        <span className="label-caps">Symbol Outline</span>
        {file && <Badge variant="muted">{file.symbols.length}</Badge>}
      </div>

      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto">
        {!file ? (
          <p className="px-3 py-6 text-center text-[11px] text-faint">Select a file to inspect its symbols.</p>
        ) : (
          <>
            <div className="border-b border-edge-soft px-3 py-2">
              <p className="truncate font-mono text-[10px] text-muted" title={file.path}>
                {file.path}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <Badge variant="outline">{file.loc} loc</Badge>
                <Badge variant="outline">{file.imports.length} imports</Badge>
                {file.inCycle && <Badge variant="amber">circular</Badge>}
              </div>
            </div>

            <div className="px-1.5 py-2">
              {file.symbols.length === 0 ? (
                <p className="px-2 py-3 text-[11px] text-faint">No declarations detected.</p>
              ) : (
                file.symbols.map((symbol) => {
                  const meta = KIND_META[symbol.kind];
                  const Icon = meta.icon;
                  const active = activeSymbolId === symbol.id;
                  return (
                    <button
                      key={symbol.id}
                      type="button"
                      onClick={() => onSelectSymbol(symbol)}
                      title={symbol.signature}
                      className={cn(
                        "group flex w-full items-start gap-2 rounded px-2 py-1.5 text-left transition-colors",
                        active ? "bg-accent/10" : "hover:bg-white/[0.035]",
                      )}
                    >
                      <Icon className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", meta.className)} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-1.5">
                          <span
                            className={cn(
                              "truncate font-mono text-[11px]",
                              active ? "text-accent" : "text-ink/90",
                            )}
                          >
                            {symbol.name}
                          </span>
                          {symbol.exported && (
                            <span className="shrink-0 font-mono text-[9px] text-emerald/80">exp</span>
                          )}
                        </span>
                        <span className="block font-mono text-[9px] text-faint">
                          {meta.label} · L{symbol.startLine}–{symbol.endLine}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="border-t border-edge-soft px-1.5 py-2">
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="label-caps">Imports</span>
                <span className="font-mono text-[9px] text-faint">{file.imports.length}</span>
              </div>
              {file.imports.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-faint">No imports in this module.</p>
              ) : (
                file.imports.map((entry, index) => {
                  const resolved = entry.resolvedPath;
                  return (
                    <button
                      key={`${entry.source}:${index}`}
                      type="button"
                      disabled={!resolved}
                      onClick={() => resolved && onOpenFile(resolved, 1)}
                      className={cn(
                        "group flex w-full items-center gap-2 rounded px-2 py-1.5 text-left transition-colors",
                        resolved ? "hover:bg-white/[0.035]" : "cursor-default",
                      )}
                      title={resolved ? `Open ${resolved}` : "External package"}
                    >
                      {entry.isExternal ? (
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-amber/80" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-emerald/80" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[10px] text-muted group-hover:text-ink">
                          {entry.source}
                        </span>
                        <span className="block truncate font-mono text-[9px] text-faint">
                          {entry.isExternal ? "external package" : (resolved ?? "unresolved")} · L{entry.line}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
