"use client";

import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface AiMarkdownProps {
  content: string;
  onJump: (path: string, line: number) => void;
}

function renderInline(text: string, onJump: (path: string, line: number) => void): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  const pushText = (value: string): void => {
    if (value) nodes.push(<Fragment key={`t-${key++}`}>{value}</Fragment>);
  };

  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]\n]+?):(\d+)\]/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    pushText(text.slice(cursor, match.index));
    if (match[1]) {
      nodes.push(<strong key={`b-${key++}`}>{match[1]}</strong>);
    } else if (match[2]) {
      nodes.push(
        <code key={`c-${key++}`} className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[10px] text-sky-200">
          {match[2]}
        </code>,
      );
    } else if (match[3] && match[4]) {
      const path = match[3];
      const line = Number(match[4]);
      nodes.push(
        <button
          key={`cite-${key++}`}
          type="button"
          onClick={() => onJump(path, line)}
          className="mx-0.5 inline-flex items-center rounded border border-accent/25 bg-accent/10 px-1 py-0 font-mono text-[9px] leading-4 text-accent transition-colors hover:border-accent/60 hover:bg-accent/20"
          title={`Jump to ${path}:${line}`}
        >
          {path.split("/").pop()}:{line}
        </button>,
      );
    }
    cursor = match.index + match[0].length;
  }

  pushText(text.slice(cursor));
  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line) && line.includes("-");
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function AiMarkdown({ content, onJump }: AiMarkdownProps) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";

    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push(
        <pre
          key={`code-${key++}`}
          className="mb-2.5 overflow-x-auto rounded-md border border-edge bg-[#0A0A0D] p-2.5 font-mono text-[10px] leading-relaxed text-zinc-300"
        >
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    if (line.trim().startsWith("|") && isTableSeparator(lines[index + 1] ?? "")) {
      const header = tableCells(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && (lines[index] ?? "").trim().startsWith("|")) {
        rows.push(tableCells(lines[index] ?? ""));
        index += 1;
      }
      blocks.push(
        <div key={`table-${key++}`} className="mb-3 overflow-x-auto rounded-md border border-edge/70">
          <table>
            <thead>
              <tr>
                {header.map((cell, cellIndex) => (
                  <th key={cellIndex}>{renderInline(cell, onJump)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>{renderInline(cell, onJump)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*[-*]\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ul key={`list-${key++}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, onJump)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      (lines[index] ?? "").trim() !== "" &&
      !/^\s*[-*]\s+/.test(lines[index] ?? "") &&
      !(lines[index] ?? "").trim().startsWith("```") &&
      !(lines[index] ?? "").trim().startsWith("|")
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push(
      <p key={`p-${key++}`} className={cn(paragraph.join(" ").startsWith("**") && "text-ink")}>
        {renderInline(paragraph.join(" "), onJump)}
      </p>,
    );
  }

  return <div className="ai-markdown text-[11.5px] leading-[1.65] text-zinc-400">{blocks}</div>;
}
