"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { FileAnalysis } from "@/lib/types";

interface TreeFile {
  type: "file";
  name: string;
  path: string;
  symbolCount: number;
  inCycle: boolean;
}

interface TreeFolder {
  type: "folder";
  name: string;
  path: string;
  children: TreeNode[];
}

type TreeNode = TreeFile | TreeFolder;

function buildTree(files: FileAnalysis[]): TreeFolder {
  const root: TreeFolder = { type: "folder", name: "", path: "", children: [] };

  for (const file of files) {
    const segments = file.path.split("/");
    let cursor = root;

    segments.forEach((segment, index) => {
      const isLeaf = index === segments.length - 1;
      const path = segments.slice(0, index + 1).join("/");

      if (isLeaf) {
        cursor.children.push({
          type: "file",
          name: segment,
          path: file.path,
          symbolCount: file.symbols.length,
          inCycle: file.inCycle,
        });
        return;
      }

      let folder = cursor.children.find(
        (child): child is TreeFolder => child.type === "folder" && child.name === segment,
      );
      if (!folder) {
        folder = { type: "folder", name: segment, path, children: [] };
        cursor.children.push(folder);
      }
      cursor = folder;
    });
  }

  const sort = (folder: TreeFolder): void => {
    folder.children.sort((left, right) => {
      if (left.type !== right.type) return left.type === "folder" ? -1 : 1;
      return left.name.localeCompare(right.name);
    });
    folder.children.forEach((child) => {
      if (child.type === "folder") sort(child);
    });
  };

  sort(root);
  return root;
}

function ancestorsOf(path: string): string[] {
  const segments = path.split("/");
  return segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join("/"));
}

function fileAccent(path: string): string {
  if (path.endsWith(".tsx") || path.endsWith(".jsx")) return "text-sky-300";
  if (path.endsWith(".ts")) return "text-blue-400";
  return "text-amber-300";
}

interface FileExplorerProps {
  files: FileAnalysis[];
  activePath: string;
  onOpenFile: (path: string) => void;
}

export function FileExplorer({ files, activePath, onOpenFile }: FileExplorerProps) {
  const tree = useMemo(() => buildTree(files), [files]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["src"]));
  const [query, setQuery] = useState("");

  useEffect(() => {
    setExpanded((previous) => {
      const next = new Set(previous);
      ancestorsOf(activePath).forEach((path) => next.add(path));
      return next;
    });
  }, [activePath]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return files
      .filter((file) => file.path.toLowerCase().includes(needle))
      .slice(0, 60)
      .sort((a, b) => a.path.localeCompare(b.path));
  }, [files, query]);

  const toggle = (path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNodes = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      if (node.type === "folder") {
        const isOpen = expanded.has(node.path);
        return (
          <div key={`folder:${node.path}`}>
            <button
              type="button"
              onClick={() => toggle(node.path)}
              className="group flex h-[26px] w-full items-center gap-1.5 rounded px-1.5 text-left text-[11px] text-muted transition-colors hover:bg-white/[0.035] hover:text-ink"
              style={{ paddingLeft: 6 + depth * 12 }}
              aria-expanded={isOpen}
            >
              <ChevronRight
                className={cn("h-3 w-3 shrink-0 text-faint transition-transform", isOpen && "rotate-90")}
              />
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-accent/70" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-faint" />
              )}
              <span className="truncate font-mono">{node.name}</span>
            </button>
            {isOpen && <div>{renderNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const active = node.path === activePath;
      return (
        <button
          key={`file:${node.path}`}
          type="button"
          onClick={() => onOpenFile(node.path)}
          title={node.path}
          className={cn(
            "group relative flex h-[26px] w-full items-center gap-1.5 rounded px-1.5 text-left text-[11px] transition-colors",
            active
              ? "bg-accent/10 text-ink"
              : "text-muted hover:bg-white/[0.035] hover:text-ink",
          )}
          style={{ paddingLeft: 6 + depth * 12 + 14 }}
        >
          {active && <span className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-accent" />}
          <FileCode2 className={cn("h-3.5 w-3.5 shrink-0", fileAccent(node.path))} />
          <span className="truncate font-mono">{node.name}</span>
          <span className="ml-auto flex items-center gap-1">
            {node.inCycle && <span className="h-1 w-1 rounded-full bg-amber" title="Circular dependency" />}
            <span className="font-mono text-[9px] text-faint opacity-0 transition-opacity group-hover:opacity-100">
              {node.symbolCount}
            </span>
          </span>
        </button>
      );
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-edge-soft px-3">
        <span className="label-caps">Explorer</span>
        <Badge variant="muted">{files.length}</Badge>
      </div>

      <div className="shrink-0 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter files…"
            className="h-7 border-edge-soft bg-[#0C0C0F] pl-7 text-[11px]"
            aria-label="Filter files"
          />
        </div>
      </div>

      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {query.trim() ? (
          matches.length > 0 ? (
            matches.map((file) => (
              <button
                key={file.path}
                type="button"
                onClick={() => onOpenFile(file.path)}
                title={file.path}
                className={cn(
                  "flex h-[26px] w-full items-center gap-1.5 rounded px-1.5 text-left text-[11px] transition-colors",
                  file.path === activePath ? "bg-accent/10 text-ink" : "text-muted hover:bg-white/[0.035] hover:text-ink",
                )}
              >
                <FileCode2 className={cn("h-3.5 w-3.5 shrink-0", fileAccent(file.path))} />
                <span className="truncate font-mono">{file.path}</span>
              </button>
            ))
          ) : (
            <p className="px-2 py-4 text-center text-[11px] text-faint">No files match “{query}”.</p>
          )
        ) : (
          renderNodes(tree.children, 0)
        )}
      </div>

      <div className="shrink-0 border-t border-edge-soft px-3 py-2">
        <p className="font-mono text-[9px] leading-relaxed text-faint">
          Indexed .ts · .tsx · .js · .jsx
          <br />
          node_modules &amp; dist ignored
        </p>
      </div>
    </div>
  );
}
