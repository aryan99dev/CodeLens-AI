"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { Check, Circle, Loader2, ShieldCheck, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

export const INGEST_STAGES = [
  "Reading archive",
  "Validating entries & paths",
  "Parsing AST with TypeScript",
  "Resolving dependency edges",
  "Preparing workspace",
] as const;

interface IngestionOverlayProps {
  fileName: string;
  stage: number;
}

export function IngestionOverlay({ fileName, stage }: IngestionOverlayProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const target = ((Math.min(stage, INGEST_STAGES.length - 1) + 1) / INGEST_STAGES.length) * 100;

  useEffect(() => {
    if (!barRef.current) return;
    gsap.to(barRef.current, {
      width: `${target}%`,
      duration: 0.65,
      ease: "power2.out",
    });
  }, [target]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-canvas/80 px-4 backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-[440px] overflow-hidden rounded-xl border border-edge bg-panel shadow-panel">
        <div className="flex items-center gap-3 border-b border-edge px-4 py-3.5">
          <div className="relative grid h-9 w-9 place-items-center rounded-lg border border-accent/30 bg-accent/10">
            <UploadCloud className="h-4 w-4 text-accent" />
            <span className="absolute inset-0 animate-pulse-ring rounded-lg" />
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-ink">Indexing project</p>
            <p className="truncate font-mono text-[10px] text-faint">{fileName}</p>
          </div>
          <span className="ml-auto font-mono text-[10px] text-accent">{Math.round(target)}%</span>
        </div>

        <div className="px-4 pb-1 pt-4">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
            <div
              ref={barRef}
              className="h-full rounded-full bg-gradient-to-r from-sky-500 via-sky-400 to-emerald-400 shadow-[0_0_12px_rgba(56,189,248,0.5)]"
              style={{ width: "0%" }}
            />
          </div>
        </div>

        <div className="space-y-1 px-4 py-3">
          {INGEST_STAGES.map((label, index) => {
            const done = index < stage;
            const active = index === stage;
            return (
              <div
                key={label}
                className={cn(
                  "flex items-center gap-2 rounded px-1.5 py-1 font-mono text-[10.5px] transition-colors",
                  active ? "bg-accent/[0.06] text-accent" : done ? "text-muted" : "text-faint",
                )}
              >
                {done ? (
                  <Check className="h-3 w-3 text-emerald" />
                ) : active ? (
                  <Loader2 className="h-3 w-3 animate-spin text-accent" />
                ) : (
                  <Circle className="h-2.5 w-2.5 text-zinc-700" />
                )}
                {label}
                {active && <span className="ml-auto caret-blink">…</span>}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 border-t border-edge bg-[#0C0C0F] px-4 py-2.5 font-mono text-[9px] text-faint">
          <ShieldCheck className="h-3 w-3 text-emerald/80" />
          no size cap · path traversal blocked · binaries ignored
        </div>
      </div>
    </div>
  );
}
