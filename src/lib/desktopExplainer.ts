import { invoke } from "@tauri-apps/api/core";
import { buildPrompt } from "@/lib/deterministicExplainer";
import type { ExplainMode, ExplainRequest, ExplainResponse } from "@/lib/types";

interface DesktopAnswer {
  answer: string;
  provider: "ollama" | "openai-compatible";
  model: string;
}

/**
 * True inside the Tauri webview. The static desktop bundle has no Next.js API
 * routes, so the explainer talks to the Rust command instead.
 */
export function isDesktopShell(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function explainInDesktopShell(
  request: ExplainRequest,
  mode: ExplainMode,
): Promise<ExplainResponse> {
  const startedAt = Date.now();
  const prompt = buildPrompt(request, mode);
  const result = await invoke<DesktopAnswer>("explain_desktop", { prompt });

  return {
    answer: result.answer,
    provider: result.provider,
    model: result.model,
    elapsedMs: Date.now() - startedAt,
  };
}
