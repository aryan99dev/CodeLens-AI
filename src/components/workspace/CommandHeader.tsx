"use client";

import {
  Blocks,
  ChevronDown,
  Code2,
  GitFork,
  PanelLeft,
  PanelRight,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn, formatMs, pluralize } from "@/lib/utils";
import type { AnalysisMetrics, Project, ViewMode } from "@/lib/types";

interface CommandHeaderProps {
  project: Project;
  projects: Array<{ id: string; name: string }>;
  metrics: AnalysisMetrics;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onProjectChange: (id: string) => void;
  onUpload: () => void;
  onCloseBuild: () => void;
  canCloseBuild: boolean;
  onSearch: () => void;
  onToggleSidebar: () => void;
  onToggleDrawer: () => void;
  sidebarOpen: boolean;
  drawerOpen: boolean;
  isUploading: boolean;
  timingReady: boolean;
  headerRef?: React.RefObject<HTMLDivElement>;
}

const VIEW_OPTIONS: Array<{ value: ViewMode; label: string; icon: typeof Code2 }> = [
  { value: "split", label: "Split", icon: Blocks },
  { value: "graph", label: "Graph", icon: GitFork },
  { value: "code", label: "Inspector", icon: Code2 },
];

export function CommandHeader({
  project,
  projects,
  metrics,
  view,
  onViewChange,
  onProjectChange,
  onUpload,
  onCloseBuild,
  canCloseBuild,
  onSearch,
  onToggleSidebar,
  onToggleDrawer,
  sidebarOpen,
  drawerOpen,
  isUploading,
  timingReady,
  headerRef,
}: CommandHeaderProps) {
  return (
    <header
      ref={headerRef}
      className="relative z-30 flex h-[54px] shrink-0 items-center gap-2 border-b border-edge bg-panel/85 px-2 backdrop-blur-xl sm:gap-3 sm:px-3"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-accent/30 bg-accent/10 shadow-[0_0_18px_rgba(56,189,248,0.12)]">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-accent" fill="none" aria-hidden="true">
            <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </div>
        <div className="hidden items-baseline gap-1.5 sm:flex">
          <span className="text-[13px] font-semibold tracking-tight text-ink">CodeLens</span>
          <span className="font-mono text-[10px] font-medium text-accent">AI</span>
        </div>

        <span className="mx-1 hidden h-4 w-px bg-edge sm:block" />

        <div className="relative min-w-0">
          <select
            aria-label="Select project"
            value={project.id}
            onChange={(event) => onProjectChange(event.target.value)}
            className="h-7 w-[104px] appearance-none truncate rounded-md border border-edge bg-elevated pl-2.5 pr-7 font-mono text-[10px] text-ink outline-none transition-colors hover:border-zinc-600 focus:border-accent/50 sm:w-auto sm:max-w-[190px] sm:text-[11px]"
          >
            {projects.map((entry) => (
              <option key={entry.id} value={entry.id} className="bg-panel">
                {entry.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" />
        </div>

        <Badge variant={metrics.circularEdgeCount > 0 ? "amber" : "emerald"} className="hidden md:inline-flex">
          <span className={cn("h-1 w-1 rounded-full", metrics.circularEdgeCount > 0 ? "bg-amber" : "bg-emerald")} />
          {metrics.circularEdgeCount > 0 ? `${metrics.circularEdgeCount} circular` : "graph healthy"}
        </Badge>
      </div>

      <div className="mx-1 hidden h-5 w-px bg-edge lg:block" />

      <div
        className="hidden items-center gap-3 font-mono text-[10px] text-faint lg:flex"
        title={`Parser: ${metrics.parser}`}
      >
        <span>
          <span className="text-muted">{metrics.filesParsed}</span> {pluralize(metrics.filesParsed, "file")}
        </span>
        <span className="text-edge">/</span>
        <span>
          <span className="text-muted">{metrics.symbolCount}</span> symbols
        </span>
        <span className="text-edge">/</span>
        <span>
          <span className="text-muted">{metrics.edgeCount}</span> edges
        </span>
        <span className="text-edge">/</span>
        <span className="text-emerald/90">{timingReady ? formatMs(metrics.indexingTimeMs) : "—"}</span>
        <Badge variant={metrics.parser === "typescript-compiler-api" ? "accent" : "muted"} className="ml-0.5">
          {metrics.parser === "typescript-compiler-api" ? "TS API" : "client AST"}
        </Badge>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          onClick={onSearch}
          className="hidden w-[188px] justify-start gap-2 pr-1.5 text-faint md:flex"
          aria-label="Search symbols"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="flex-1 text-left text-[11px]">Find definitions…</span>
          <Kbd>⌘K</Kbd>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onSearch} className="md:hidden" aria-label="Search symbols">
          <Search className="h-4 w-4" />
        </Button>

        <div className="flex items-center rounded-md border border-edge bg-[#0C0C0F] p-0.5">
          {VIEW_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = view === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onViewChange(option.value)}
                className={cn(
                  "flex h-6 items-center gap-1.5 rounded px-2 text-[10px] font-medium transition-colors",
                  active
                    ? "bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgba(56,189,248,0.18)]"
                    : "text-faint hover:text-muted",
                )}
                aria-pressed={active}
                title={`${option.label} view`}
              >
                <Icon className="h-3 w-3" />
                <span className="hidden xl:inline">{option.label}</span>
              </button>
            );
          })}
        </div>

        {canCloseBuild ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onCloseBuild}
            className="gap-1.5 text-faint hover:text-red-300"
            title="Remove this build from the workspace and from disk"
            aria-label="Close build"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Close build</span>
          </Button>
        ) : null}

        <Button
          variant="secondary"
          size="sm"
          onClick={onUpload}
          disabled={isUploading}
          className="gap-1.5"
        >
          <Upload className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{isUploading ? "Indexing…" : "Load .zip"}</span>
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleSidebar}
          className={cn(sidebarOpen && "text-muted")}
          aria-label={sidebarOpen ? "Hide file explorer" : "Show file explorer"}
          aria-pressed={sidebarOpen}
        >
          <PanelLeft className="h-4 w-4" />
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleDrawer}
          className={cn(drawerOpen && "text-accent")}
          aria-label={drawerOpen ? "Hide AI explainer" : "Show AI explainer"}
          aria-pressed={drawerOpen}
        >
          {drawerOpen ? <Sparkles className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
        </Button>
      </div>
    </header>
  );
}
