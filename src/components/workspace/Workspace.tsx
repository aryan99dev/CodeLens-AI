"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { AlertTriangle, UploadCloud, X } from "lucide-react";
import { CommandHeader } from "@/components/workspace/CommandHeader";
import { FileExplorer } from "@/components/workspace/FileExplorer";
import { SymbolOutline } from "@/components/workspace/SymbolOutline";
import { DependencyGraph } from "@/components/workspace/DependencyGraph";
import { CodeViewer, type CodeHighlight } from "@/components/workspace/CodeViewer";
import { AiExplainerPanel } from "@/components/workspace/AiExplainerPanel";
import { SymbolSearchModal } from "@/components/workspace/SymbolSearchModal";
import { IngestionOverlay } from "@/components/workspace/IngestionOverlay";
import { StartupBuildPrompt } from "@/components/workspace/StartupBuildPrompt";
import { buildFileMap } from "@/lib/analyzerCore";
import { clearActiveBuild, loadActiveBuild, saveActiveBuild } from "@/lib/projectStore";
import {
  analyzeUploadedFiles,
  createProject,
  loadSampleProject,
  preferredEntryFile,
  sampleCatalog,
} from "@/lib/projectPipeline";
import { ingestZipArchive } from "@/lib/zipLoader";
import { cn } from "@/lib/utils";
import type {
  GraphLayoutMode,
  Project,
  SymbolInfo,
  ViewMode,
} from "@/lib/types";

const DEFAULT_PROJECT_ID = "codelens-core-engine";

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function Workspace() {
  const [project, setProject] = useState<Project>(() => loadSampleProject(DEFAULT_PROJECT_ID));
  const [uploadedProjects, setUploadedProjects] = useState<Project[]>([]);
  const [activePath, setActivePath] = useState<string>(() =>
    preferredEntryFile(loadSampleProject(DEFAULT_PROJECT_ID)),
  );
  const [view, setView] = useState<ViewMode>("split");
  const [layout, setLayout] = useState<GraphLayoutMode>("hierarchical");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlight, setHighlight] = useState<CodeHighlight | null>(null);
  const [selectedSymbolId, setSelectedSymbolId] = useState<string | null>(null);
  const [ingest, setIngest] = useState<{ fileName: string; stage: number } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [timingReady, setTimingReady] = useState(false);
  const [startupPromptOpen, setStartupPromptOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const centerRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const bootedRef = useRef(false);
  const nonceRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fileMap = useMemo(() => buildFileMap(project.analysis), [project.analysis]);
  const activeFile = fileMap.get(activePath) ?? null;
  const selectedSymbol = useMemo<SymbolInfo | null>(
    () => activeFile?.symbols.find((symbol) => symbol.id === selectedSymbolId) ?? null,
    [activeFile, selectedSymbolId],
  );

  const neighbors = useMemo(() => {
    if (!activeFile) return [];
    const outgoing = Array.from(
      new Set(
        project.analysis.edges
          .filter((edge) => edge.source === activeFile.path && edge.kind !== "external")
          .map((edge) => edge.target),
      ),
    );
    const incoming = Array.from(
      new Set(
        project.analysis.edges
          .filter((edge) => edge.target === activeFile.path && edge.kind !== "external")
          .map((edge) => edge.source),
      ),
    ).filter((path) => !outgoing.includes(path));

    return [
      ...outgoing.map((path) => ({ path, direction: "imports" as const })),
      ...incoming.map((path) => ({ path, direction: "imported-by" as const })),
    ];
  }, [activeFile, project.analysis.edges]);

  const pushHighlight = useCallback((line: number, endLine?: number) => {
    nonceRef.current += 1;
    setHighlight({ line, endLine, nonce: nonceRef.current });
  }, []);

  const openFile = useCallback(
    (path: string, line: number = 1) => {
      if (!fileMap.has(path)) return;
      setActivePath(path);
      setSelectedSymbolId(null);
      pushHighlight(line);
      setView((current) => (current === "graph" ? "split" : current));
    },
    [fileMap, pushHighlight],
  );

  const selectFile = useCallback(
    (path: string, line: number = 1) => {
      if (!fileMap.has(path)) return;
      setActivePath(path);
      setSelectedSymbolId(null);
      if (view !== "graph") pushHighlight(line);
    },
    [fileMap, pushHighlight, view],
  );

  const selectSymbol = useCallback(
    (symbol: SymbolInfo) => {
      if (!fileMap.has(symbol.filePath)) return;
      setActivePath(symbol.filePath);
      setSelectedSymbolId(symbol.id);
      pushHighlight(symbol.startLine, symbol.endLine);
      setView((current) => (current === "graph" ? "split" : current));
    },
    [fileMap, pushHighlight],
  );

  const jumpToCitation = useCallback(
    (path: string, line: number) => {
      openFile(path, line);
    },
    [openFile],
  );

  const projects = useMemo(
    () => [
      ...sampleCatalog().map(({ id, name }) => ({ id, name })),
      ...uploadedProjects.map(({ id, name }) => ({ id, name })),
    ],
    [uploadedProjects],
  );

  const handleProjectChange = useCallback(
    (id: string) => {
      const isSample = sampleCatalog().some((sample) => sample.id === id);
      const next = isSample ? loadSampleProject(id) : uploadedProjects.find((entry) => entry.id === id);
      if (!next) return;

      setProject(next);
      setActivePath(preferredEntryFile(next));
      setSelectedSymbolId(null);
      setHighlight(null);
      setSearchOpen(false);
    },
    [uploadedProjects],
  );

  const handleZip = useCallback(async (file: File) => {
    if (!/\.zip$/i.test(file.name)) {
      setError("Only .zip archives are supported.");
      return;
    }

    setStartupPromptOpen(false);
    setError(null);
    setIsUploading(true);
    setIngest({ fileName: file.name, stage: 0 });

    try {
      await wait(160);
      setIngest({ fileName: file.name, stage: 1 });
      const archive = await ingestZipArchive(file);

      setIngest({ fileName: file.name, stage: 2 });
      const { analysis, transport } = await analyzeUploadedFiles(archive.files, archive.projectName);

      setIngest({ fileName: file.name, stage: 3 });
      await wait(260);

      const nextProject = createProject(
        `upload-${Date.now()}`,
        archive.projectName,
        `Uploaded archive · ${archive.files.length} files · ${
          transport === "api" ? "TypeScript compiler API" : "client fallback"
        }${archive.rejected.length > 0 ? ` · ${archive.rejected.length} unsafe entries blocked` : ""}`,
        archive.files,
        analysis,
      );

      setIngest({ fileName: file.name, stage: 4 });
      setProject(nextProject);
      setUploadedProjects((previous) => [nextProject, ...previous].slice(0, 5));
      setActivePath(preferredEntryFile(nextProject));
      setSelectedSymbolId(null);
      setHighlight(null);
      setView("split");
      // Survives an app restart; only "Close build" deletes it.
      await saveActiveBuild(nextProject);
      await wait(420);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The archive could not be indexed.");
    } finally {
      setIngest(null);
      setIsUploading(false);
    }
  }, []);

  const closeBuild = useCallback(() => {
    const next = loadSampleProject(DEFAULT_PROJECT_ID);
    setProject(next);
    setUploadedProjects((previous) => previous.filter((entry) => entry.id !== project.id));
    setActivePath(preferredEntryFile(next));
    setSelectedSymbolId(null);
    setHighlight(null);
    setError(null);
    void clearActiveBuild();
  }, [project.id]);

  useEffect(() => {
    setTimingReady(true);
    if (window.matchMedia("(min-width: 1280px)").matches) setDrawerOpen(true);
  }, []);

  // Restore the last imported build. Closing the window keeps it; only the
  // explicit "Close build" action in the header removes it.
  useEffect(() => {
    let cancelled = false;
    void loadActiveBuild().then((stored) => {
      if (cancelled) return;
      if (stored) {
        setProject(stored);
        setUploadedProjects([stored]);
        setActivePath(preferredEntryFile(stored));
        setView("split");
      } else {
        setStartupPromptOpen(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 7000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      bootedRef.current = true;
      return;
    }

    const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });
    if (headerRef.current) {
      timeline.fromTo(headerRef.current, { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5 }, 0);
    }
    if (sidebarRef.current) {
      timeline.fromTo(sidebarRef.current, { x: -20, opacity: 0 }, { x: 0, opacity: 1, duration: 0.55 }, 0.08);
    }
    if (centerRef.current) {
      timeline.fromTo(
        centerRef.current,
        { y: 16, opacity: 0, scale: 0.994 },
        { y: 0, opacity: 1, scale: 1, duration: 0.6, transformOrigin: "center top" },
        0.16,
      );
    }
    if (drawerRef.current) {
      timeline.fromTo(drawerRef.current, { x: 24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.55 }, 0.24);
    }
    bootedRef.current = true;

    return () => {
      timeline.kill();
    };
  }, []);

  useEffect(() => {
    if (!bootedRef.current || !drawerOpen || !drawerRef.current) return;
    gsap.fromTo(
      drawerRef.current,
      { x: 24, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.45, ease: "power3.out" },
    );
  }, [drawerOpen]);

  return (
    <div
      ref={rootRef}
      className="flex h-dvh flex-col overflow-hidden bg-canvas"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void handleZip(file);
      }}
    >
      <CommandHeader
        headerRef={headerRef}
        project={project}
        projects={projects}
        metrics={project.analysis.metrics}
        view={view}
        onViewChange={setView}
        onProjectChange={handleProjectChange}
        onUpload={() => fileInputRef.current?.click()}
        onCloseBuild={closeBuild}
        canCloseBuild={project.id.startsWith("upload-")}
        onSearch={() => setSearchOpen(true)}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        onToggleDrawer={() => setDrawerOpen((open) => !open)}
        sidebarOpen={sidebarOpen}
        drawerOpen={drawerOpen}
        isUploading={isUploading}
        timingReady={timingReady}
      />

      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <>
            <div
              className="fixed inset-x-0 bottom-0 top-[54px] z-20 bg-black/55 backdrop-blur-sm lg:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside
              ref={sidebarRef}
              className="fixed inset-y-[54px] left-0 z-40 flex w-[272px] shrink-0 flex-col border-r border-edge bg-panel lg:static lg:inset-auto lg:z-auto lg:w-[262px]"
            >
              <FileExplorer
                files={project.analysis.files}
                activePath={activePath}
                onOpenFile={openFile}
              />
              <div className="h-px shrink-0 bg-edge" />
              <SymbolOutline
                file={activeFile}
                activeSymbolId={selectedSymbolId}
                onSelectSymbol={selectSymbol}
                onOpenFile={openFile}
              />
            </aside>
          </>
        )}

        <main ref={centerRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
          {view !== "code" && (
            <section
              className={cn(
                "min-h-0",
                view === "split" ? "h-[52%] shrink-0 max-md:h-[46%]" : "flex-1",
              )}
            >
              <DependencyGraph
                analysis={project.analysis}
                activeFile={activeFile?.path ?? null}
                layout={layout}
                onLayoutChange={setLayout}
                onSelectFile={selectFile}
                onOpenFile={openFile}
                animationToken={view}
              />
            </section>
          )}

          {view !== "graph" && (
            <section
              className={cn(
                "min-h-0 flex-1",
                view === "split" && "border-t border-edge",
              )}
            >
              <CodeViewer
                file={activeFile}
                source={activeFile ? (project.sources[activeFile.path] ?? "") : ""}
                highlight={highlight}
                selectedSymbol={selectedSymbol}
                onOpenFile={openFile}
                onSelectSymbol={selectSymbol}
                onOpenSearch={() => setSearchOpen(true)}
              />
            </section>
          )}
        </main>

        {drawerOpen && (
          <>
            <div
              className="fixed inset-x-0 bottom-0 top-[54px] z-20 bg-black/55 backdrop-blur-sm xl:hidden"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside
              ref={drawerRef}
              className="fixed inset-y-[54px] right-0 z-40 flex w-[min(92vw,380px)] shrink-0 flex-col border-l border-edge bg-panel xl:static xl:inset-auto xl:z-auto xl:w-[380px]"
            >
              <AiExplainerPanel
                key={project.id}
                projectName={project.name}
                file={activeFile}
                source={activeFile ? (project.sources[activeFile.path] ?? "") : ""}
                symbols={activeFile?.symbols ?? []}
                imports={activeFile?.imports ?? []}
                neighbors={neighbors}
                onJump={jumpToCitation}
                onClose={() => setDrawerOpen(false)}
              />
            </aside>
          </>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleZip(file);
        }}
      />

      <SymbolSearchModal
        open={searchOpen}
        analysis={project.analysis}
        onClose={() => setSearchOpen(false)}
        onSelectSymbol={selectSymbol}
        onOpenFile={openFile}
      />

      {ingest && <IngestionOverlay fileName={ingest.fileName} stage={ingest.stage} />}

      <StartupBuildPrompt
        open={startupPromptOpen}
        onChooseZip={() => {
          setStartupPromptOpen(false);
          fileInputRef.current?.click();
        }}
        onExplore={() => setStartupPromptOpen(false)}
      />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-canvas/70 backdrop-blur-sm">
          <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-accent/50 bg-panel/95 px-12 py-10 shadow-panel">
            <UploadCloud className="h-8 w-8 text-accent" />
            <p className="mt-3 text-sm font-medium text-ink">Drop your .zip to index</p>
            <p className="mt-1 font-mono text-[10px] text-faint">
              No size cap · .ts/.tsx/.js/.jsx only · unsafe paths blocked
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="fixed bottom-5 left-1/2 z-[70] flex max-w-[min(92vw,520px)] -translate-x-1/2 items-start gap-2.5 rounded-lg border border-red-500/30 bg-[#1A0F10] px-3.5 py-2.5 shadow-panel">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="flex-1 text-[11.5px] leading-relaxed text-red-200">{error}</p>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-400/70 transition-colors hover:text-red-200"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
