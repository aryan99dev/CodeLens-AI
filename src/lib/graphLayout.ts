import { MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import type { AnalysisResult, GraphLayoutMode } from "@/lib/types";
import { baseName, dirName } from "@/lib/utils";

export interface FileNodeData extends Record<string, unknown> {
  path: string;
  label: string;
  directory: string;
  symbolCount: number;
  loc: number;
  inCycle: boolean;
  isExternal: boolean;
  active: boolean;
  importedByCount: number;
}

export const NODE_WIDTH = 216;
export const NODE_HEIGHT = 84;

export interface GraphElements {
  nodes: Array<Node<FileNodeData>>;
  edges: Edge[];
}

function computeDepths(analysis: AnalysisResult): Map<string, number> {
  const internal = analysis.edges.filter((edge) => edge.kind !== "external");
  const depths = new Map<string, number>();
  analysis.files.forEach((file) => depths.set(file.path, 0));

  // Relaxation is bounded by the node count so import cycles cannot loop forever.
  const passes = Math.min(analysis.files.length, 80);
  for (let pass = 0; pass < passes; pass += 1) {
    let changed = false;
    for (const edge of internal) {
      const sourceDepth = depths.get(edge.source) ?? 0;
      const targetDepth = depths.get(edge.target) ?? 0;
      if (targetDepth < sourceDepth + 1 && sourceDepth + 1 < passes) {
        depths.set(edge.target, sourceDepth + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const sourcesOfExternal = new Set(
    analysis.edges.filter((edge) => edge.kind === "external").map((edge) => edge.source),
  );
  let externalDepth = 1;
  sourcesOfExternal.forEach((source) => {
    externalDepth = Math.max(externalDepth, (depths.get(source) ?? 0) + 1);
  });
  analysis.edges
    .filter((edge) => edge.kind === "external")
    .forEach((edge) => depths.set(edge.target, externalDepth));

  return depths;
}

function nodeData(analysis: AnalysisResult, path: string, activeFile: string | null): FileNodeData {
  const file = analysis.files.find((entry) => entry.path === path);
  const external = path.startsWith("external:");
  const importedByCount = analysis.edges.filter((edge) => edge.target === path).length;

  return {
    path,
    label: external ? path.replace("external:", "") : baseName(path),
    directory: external ? "external package" : dirName(path),
    symbolCount: file?.symbols.length ?? 0,
    loc: file?.loc ?? 0,
    inCycle: file?.inCycle ?? false,
    isExternal: external,
    active: path === activeFile,
    importedByCount,
  };
}

function buildEdges(analysis: AnalysisResult): Edge[] {
  return analysis.edges.map((edge) => {
    const color =
      edge.kind === "circular" ? "#F59E0B" : edge.kind === "external" ? "#52525B" : "#10B981";
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "smoothstep",
      animated: edge.kind === "circular",
      label: edge.kind === "external" ? edge.specifier : undefined,
      labelStyle: { fill: "#71717A", fontSize: 9, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: "#111114" },
      labelBgPadding: [4, 2] as [number, number],
      style: {
        stroke: color,
        strokeWidth: edge.kind === "circular" ? 1.8 : 1.2,
        strokeDasharray: edge.kind === "external" ? "4 4" : undefined,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color,
        width: 14,
        height: 14,
      },
      data: { kind: edge.kind, specifier: edge.specifier },
    };
  });
}

export function buildGraphElements(
  analysis: AnalysisResult,
  layout: GraphLayoutMode,
  activeFile: string | null,
): GraphElements {
  const depths = computeDepths(analysis);
  const groups = new Map<number, string[]>();

  analysis.files.forEach((file) => {
    const depth = depths.get(file.path) ?? 0;
    const bucket = groups.get(depth) ?? [];
    bucket.push(file.path);
    groups.set(depth, bucket);
  });

  const externalTargets = Array.from(
    new Set(analysis.edges.filter((edge) => edge.kind === "external").map((edge) => edge.target)),
  );
  const externalDepth = Math.max(0, ...Array.from(groups.keys())) + 1;
  if (externalTargets.length > 0) {
    groups.set(externalDepth, externalTargets);
  }

  const orderedDepths = Array.from(groups.keys()).sort((a, b) => a - b);
  const maxRows = Math.max(1, ...Array.from(groups.values()).map((group) => group.length));
  const nodes: Array<Node<FileNodeData>> = [];

  orderedDepths.forEach((depth, columnIndex) => {
    const paths = groups.get(depth) ?? [];
    paths.sort((a, b) => a.localeCompare(b));

    paths.forEach((path, rowIndex) => {
      let x: number;
      let y: number;

      if (layout === "hierarchical") {
        const columnHeight = paths.length * (NODE_HEIGHT + 26);
        const canvasHeight = maxRows * (NODE_HEIGHT + 26);
        x = columnIndex * (NODE_WIDTH + 96);
        y = (canvasHeight - columnHeight) / 2 + rowIndex * (NODE_HEIGHT + 26);
      } else {
        const ringIndex = columnIndex + 1;
        const radius = 250 + ringIndex * 210;
        const angleStep = (Math.PI * 2) / Math.max(paths.length, 1);
        const angle = rowIndex * angleStep - Math.PI / 2;
        x = Math.cos(angle) * radius + 700 - NODE_WIDTH / 2;
        y = Math.sin(angle) * radius + 700 - NODE_HEIGHT / 2;
      }

      nodes.push({
        id: path,
        type: "fileNode",
        position: { x, y },
        data: nodeData(analysis, path, activeFile),
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
      });
    });
  });

  return { nodes, edges: buildEdges(analysis) };
}

export function connectedPaths(analysis: AnalysisResult, path: string): Set<string> {
  const connected = new Set<string>([path]);
  analysis.edges.forEach((edge) => {
    if (edge.source === path && !edge.target.startsWith("external:")) connected.add(edge.target);
    if (edge.target === path && !edge.source.startsWith("external:")) connected.add(edge.source);
  });
  return connected;
}
