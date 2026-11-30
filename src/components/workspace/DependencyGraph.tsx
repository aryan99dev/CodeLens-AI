"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import gsap from "gsap";
import {
  AlertTriangle,
  ArrowUpRight,
  Code2,
  GitBranch,
  Orbit,
  Package,
} from "lucide-react";
import { buildGraphElements, connectedPaths, type FileNodeData } from "@/lib/graphLayout";
import { cn } from "@/lib/utils";
import type { AnalysisResult, GraphLayoutMode } from "@/lib/types";

const FileNode = memo(function FileNode({ data, selected }: NodeProps<Node<FileNodeData>>) {
  const external = data.isExternal;
  return (
    <div
      className={cn(
        "file-node relative flex h-[84px] w-[216px] flex-col justify-between rounded-lg border px-3 py-2.5 transition-colors",
        external
          ? "border-dashed border-zinc-700/80 bg-[#101013]"
          : "border-[#303036] bg-[#141418] shadow-[0_10px_28px_rgba(0,0,0,0.4)]",
        selected && "border-accent/70",
        data.inCycle && !external && "border-amber/50",
      )}
    >
      <Handle type="target" position={Position.Left} className="!-left-[4px]" />
      <div className="flex items-center gap-1.5">
        {external ? (
          <Package className="h-3.5 w-3.5 shrink-0 text-amber/80" />
        ) : (
          <Code2 className={cn("h-3.5 w-3.5 shrink-0", data.inCycle ? "text-amber" : "text-accent")} />
        )}
        <span className="truncate font-mono text-[11px] font-medium text-ink">{data.label}</span>
        {data.inCycle && <AlertTriangle className="ml-auto h-3 w-3 shrink-0 text-amber" />}
      </div>

      <p className="truncate font-mono text-[9px] leading-none text-faint" title={data.directory}>
        {data.directory}
      </p>

      <div className="flex items-center gap-2 font-mono text-[9px] text-faint">
        {external ? (
          <span className="text-amber/80">external dependency</span>
        ) : (
          <>
            <span className="text-muted">{data.symbolCount}</span>
            <span>symbols</span>
            <span className="text-edge">·</span>
            <span>{data.loc} loc</span>
            {data.importedByCount > 0 && (
              <>
                <span className="text-edge">·</span>
                <span>{data.importedByCount} in</span>
              </>
            )}
          </>
        )}
      </div>

      <Handle type="source" position={Position.Right} className="!-right-[4px]" />
    </div>
  );
});

const nodeTypes: NodeTypes = { fileNode: FileNode };

interface DependencyGraphProps {
  analysis: AnalysisResult;
  activeFile: string | null;
  layout: GraphLayoutMode;
  onLayoutChange: (layout: GraphLayoutMode) => void;
  onSelectFile: (path: string, line?: number) => void;
  onOpenFile: (path: string, line?: number) => void;
  animationToken?: string;
}

export function DependencyGraph({
  analysis,
  activeFile,
  layout,
  onLayoutChange,
  onSelectFile,
  onOpenFile,
  animationToken,
}: DependencyGraphProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const elements = useMemo(
    () => buildGraphElements(analysis, layout, activeFile),
    [analysis, layout, activeFile],
  );

  const highlighted = useMemo(
    () => (activeFile ? connectedPaths(analysis, activeFile) : null),
    [analysis, activeFile],
  );

  const nodes = useMemo(
    () =>
      elements.nodes.map((node) => ({
        ...node,
        selected: node.id === activeFile,
        className: highlighted && !highlighted.has(node.id) ? "dimmed" : undefined,
      })),
    [elements.nodes, activeFile, highlighted],
  );

  const edges = useMemo(
    () =>
      elements.edges.map((edge) => {
        if (!activeFile) return edge;
        const touches = edge.source === activeFile || edge.target === activeFile;
        return {
          ...edge,
          className: touches ? "highlighted" : "dimmed",
          zIndex: touches ? 10 : 0,
        };
      }),
    [elements.edges, activeFile],
  );

  useEffect(() => {
    const container = wrapperRef.current;
    if (!container) return;

    const context = gsap.context(() => {
      const nodeElements = container.querySelectorAll(".react-flow__node");
      // Animate the card inside the node shell. React Flow positions the shell
      // with an inline transform, so touching it would collapse every node
      // onto the same coordinates.
      const nodeCards = container.querySelectorAll(".react-flow__node .file-node");
      if (nodeElements.length > 0) {
        gsap.fromTo(
          nodeElements,
          { opacity: 0 },
          {
            opacity: 1,
            duration: 0.4,
            stagger: { each: 0.02, from: "start" },
            ease: "power2.out",
          },
        );
      }
      if (nodeCards.length > 0) {
        gsap.fromTo(
          nodeCards,
          { scale: 0.94, y: 12 },
          {
            scale: 1,
            y: 0,
            duration: 0.5,
            stagger: { each: 0.02, from: "start" },
            ease: "power3.out",
            clearProps: "transform",
          },
        );
      }

      const paths = container.querySelectorAll<SVGPathElement>(".react-flow__edge-path");
      paths.forEach((path, index) => {
        const delay = 0.12 + Math.min(index * 0.015, 0.5);
        const edgeGroup = path.closest(".react-flow__edge");
        const keepsDashes =
          edgeGroup?.classList.contains("animated") || Boolean(path.style.strokeDasharray);

        // Dashed external/circular edges fade in; preserve their dash pattern while doing so.
        if (keepsDashes) {
          gsap.fromTo(
            path,
            { opacity: 0.1 },
            { opacity: 1, duration: 0.7, delay, ease: "power2.out" },
          );
          return;
        }

        let length = 120;
        try {
          length = Math.max(60, path.getTotalLength());
        } catch {
          length = 160;
        }
        gsap.fromTo(
          path,
          { strokeDasharray: length, strokeDashoffset: length, opacity: 0.15 },
          {
            strokeDashoffset: 0,
            opacity: 1,
            duration: 0.9,
            delay,
            ease: "power2.out",
          },
        );
      });
    }, container);

    return () => context.revert();
  }, [layout, analysis, animationToken]);

  const activeNodeData = activeFile ? nodes.find((node) => node.id === activeFile) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0A0A0D]">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-edge-soft bg-panel/60 px-3">
        <div className="flex items-center gap-1.5">
          <GitBranch className="h-3.5 w-3.5 text-accent" />
          <span className="text-[11px] font-medium text-ink">Dependency Graph</span>
          <span className="font-mono text-[9px] text-faint">
            {nodes.length} nodes · {edges.length} edges
          </span>
        </div>

        <div className="ml-auto flex items-center gap-4">
          <div className="hidden items-center gap-3 font-mono text-[9px] text-faint md:flex">
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald" /> internal
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-amber" /> circular
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" /> external
            </span>
          </div>

          <div className="flex items-center rounded-md border border-edge bg-[#0C0C0F] p-0.5">
            <button
              type="button"
              onClick={() => onLayoutChange("hierarchical")}
              className={cn(
                "flex h-6 items-center gap-1 rounded px-2 text-[10px] transition-colors",
                layout === "hierarchical" ? "bg-accent/15 text-accent" : "text-faint hover:text-muted",
              )}
              title="Hierarchical layout"
              aria-pressed={layout === "hierarchical"}
            >
              <GitBranch className="h-3 w-3" /> Hierarchical
            </button>
            <button
              type="button"
              onClick={() => onLayoutChange("radial")}
              className={cn(
                "flex h-6 items-center gap-1 rounded px-2 text-[10px] transition-colors",
                layout === "radial" ? "bg-accent/15 text-accent" : "text-faint hover:text-muted",
              )}
              title="Radial layout"
              aria-pressed={layout === "radial"}
            >
              <Orbit className="h-3 w-3" /> Radial
            </button>
          </div>
        </div>
      </div>

      <div ref={wrapperRef} className="relative min-h-0 flex-1">
        {nodes.length === 0 ? (
          <div className="grid h-full place-items-center text-center">
            <div>
              <GitBranch className="mx-auto h-8 w-8 text-zinc-700" />
              <p className="mt-2 text-xs text-muted">No dependency edges were resolved.</p>
            </div>
          </div>
        ) : (
          <ReactFlow
            key={`${layout}:${animationToken ?? "static"}`}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.22, maxZoom: 1.15 }}
            minZoom={0.15}
            maxZoom={2}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            proOptions={{ hideAttribution: false }}
            onNodeClick={(_event, node) => {
              if (!node.id.startsWith("external:")) onSelectFile(node.id, 1);
            }}
            onNodeDoubleClick={(_event, node) => {
              if (!node.id.startsWith("external:")) onOpenFile(node.id, 1);
            }}
            colorMode="dark"
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#27272A" />
            <Controls showInteractive={false} position="bottom-left" />
          </ReactFlow>
        )}

        {activeNodeData && !activeNodeData.data.isExternal && (
          <button
            type="button"
            onClick={() => activeFile && onOpenFile(activeFile, 1)}
            className="absolute bottom-3 right-3 flex max-w-[70%] items-center gap-1.5 rounded-md border border-edge bg-panel/95 px-2.5 py-1.5 text-left font-mono text-[10px] text-muted shadow-panel backdrop-blur transition-colors hover:border-accent/40 hover:text-accent"
          >
            <Code2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{activeFile}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
