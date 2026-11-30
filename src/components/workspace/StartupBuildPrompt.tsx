"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { FileArchive, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface StartupBuildPromptProps {
  open: boolean;
  onChooseZip: () => void;
  onExplore: () => void;
}

/**
 * Shown on launch when no previously imported build is restored. The workspace
 * behind it already shows the CodeLens engine structure, so exploring is a
 * first-class choice next to importing an archive.
 */
export function StartupBuildPrompt({ open, onChooseZip, onExplore }: StartupBuildPromptProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onExplore();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onExplore, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Load a codebase"
    >
      <button
        type="button"
        aria-label="Explore the CodeLens engine"
        className="absolute inset-0 cursor-default bg-black/65 backdrop-blur-[3px]"
        onClick={onExplore}
      />

      <div className="relative w-full max-w-[430px] overflow-hidden rounded-xl border border-edge bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-2 border-b border-edge px-4 py-3">
          <div className="grid h-8 w-8 place-items-center rounded-lg border border-accent/30 bg-accent/10">
            <Sparkles className="h-4 w-4 text-accent" />
          </div>
          <div>
            <p className="text-[12.5px] font-medium text-ink">Load your codebase</p>
            <p className="font-mono text-[9px] text-faint">zip in · graph out</p>
          </div>
        </div>

        <div className="space-y-3 px-4 py-4">
          <p className="text-[11.5px] leading-relaxed text-muted">
            The workspace behind this card is the{" "}
            <span className="text-ink">CodeLens engine</span> itself — its dependency graph, symbols
            and line ranges are indexed and ready to explore.
          </p>
          <p className="text-[11.5px] leading-relaxed text-muted">
            Drop a <span className="font-mono text-ink">.zip</span> of any TypeScript or JavaScript
            project to replace it. Archives are parsed on this machine; there is no upload size cap.
          </p>

          <div className="flex items-start gap-1.5 rounded-md border border-edge bg-[#0C0C0F] px-2.5 py-2 font-mono text-[9px] leading-relaxed text-faint">
            <ShieldCheck className="mt-px h-3 w-3 shrink-0 text-emerald/80" />
            <span>Path traversal blocked · binaries and node_modules skipped · 2000 indexed files</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-1.5 border-t border-edge px-4 py-3">
          <Button variant="ghost" size="sm" onClick={onExplore}>
            Explore engine
          </Button>
          <Button variant="solid" size="sm" onClick={onChooseZip} className="gap-1.5">
            <FileArchive className="h-3.5 w-3.5" />
            Choose .zip
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
