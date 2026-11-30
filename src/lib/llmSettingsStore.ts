import {
  getLlmSettings,
  listLlmModels,
  saveLlmSettings,
  type LlmModelList,
  type LlmProvider,
  type LlmSettingsInput,
  type LlmSettingsView,
  type LlmThinking,
} from "@/lib/desktopSettings";
import { isDesktopShell } from "@/lib/desktopExplainer";

/**
 * One settings surface for both runtimes. In the Tauri shell the values live in
 * `~/.codelens/config.json` and the Rust side performs every request. In the web
 * build they live in this browser's localStorage and travel with each
 * `/api/explain` call as an explicit, per-request override.
 */
const WEB_STORAGE_KEY = "codelens.llm-settings";

interface WebLlmConfig {
  provider: LlmProvider;
  ollama_base_url: string;
  ollama_model: string;
  openai_base_url: string;
  openai_model: string;
  /** Browser-local only; never bundled and never sent anywhere else. */
  api_key: string;
  thinking: LlmThinking;
}

const WEB_DEFAULTS: WebLlmConfig = {
  provider: "ollama",
  ollama_base_url: "",
  ollama_model: "",
  openai_base_url: "",
  openai_model: "",
  api_key: "",
  thinking: "off",
};

function readWebConfig(): WebLlmConfig {
  if (typeof window === "undefined") return WEB_DEFAULTS;
  try {
    const raw = window.localStorage.getItem(WEB_STORAGE_KEY);
    if (!raw) return WEB_DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<WebLlmConfig>;
    return {
      provider: parsed.provider === "openai-compatible" ? "openai-compatible" : "ollama",
      ollama_base_url: typeof parsed.ollama_base_url === "string" ? parsed.ollama_base_url : "",
      ollama_model: typeof parsed.ollama_model === "string" ? parsed.ollama_model : "",
      openai_base_url: typeof parsed.openai_base_url === "string" ? parsed.openai_base_url : "",
      openai_model: typeof parsed.openai_model === "string" ? parsed.openai_model : "",
      api_key: typeof parsed.api_key === "string" ? parsed.api_key : "",
      thinking:
        parsed.thinking === "low" || parsed.thinking === "medium" || parsed.thinking === "high"
          ? parsed.thinking
          : "off",
    };
  } catch {
    return WEB_DEFAULTS;
  }
}

function writeWebConfig(config: WebLlmConfig): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(config));
}

function viewFromWebConfig(config: WebLlmConfig): LlmSettingsView {
  const isOpenAi = config.provider === "openai-compatible";
  const model = isOpenAi ? config.openai_model : config.ollama_model;
  const baseUrl = isOpenAi
    ? config.openai_base_url || "https://api.openai.com/v1"
    : config.ollama_base_url || "http://localhost:11434";

  const error = !model
    ? "No model selected. Open Settings in the AI panel and choose one."
    : isOpenAi && !config.api_key
      ? "The API provider is selected but no API key is saved. Open Settings in the AI panel and add your key."
      : null;

  return {
    provider: error ? "none" : config.provider,
    provider_choice: config.provider,
    model: error ? "" : model,
    base_url: baseUrl,
    has_api_key: Boolean(config.api_key),
    config_path: "browser localStorage · this device",
    env_overrides: [],
    ollama_base_url: config.ollama_base_url,
    ollama_model: config.ollama_model,
    openai_base_url: config.openai_base_url,
    openai_model: config.openai_model,
    thinking: config.thinking,
    error,
  };
}

export async function getSettings(): Promise<LlmSettingsView> {
  return isDesktopShell() ? getLlmSettings() : viewFromWebConfig(readWebConfig());
}

export async function saveSettings(input: LlmSettingsInput): Promise<LlmSettingsView> {
  if (isDesktopShell()) return saveLlmSettings(input);

  const current = readWebConfig();
  const apiKey =
    input.api_key === null ? current.api_key : input.api_key.trim() ? input.api_key.trim() : "";
  const next: WebLlmConfig = {
    provider: input.provider,
    ollama_base_url: input.ollama_base_url,
    ollama_model: input.ollama_model,
    openai_base_url: input.openai_base_url,
    openai_model: input.openai_model,
    api_key: apiKey,
    thinking: input.thinking,
  };
  writeWebConfig(next);
  return viewFromWebConfig(next);
}

export async function listModels(input: {
  provider: LlmProvider;
  base_url: string;
  api_key: string | null;
}): Promise<LlmModelList> {
  if (isDesktopShell()) return listLlmModels(input);

  const response = await fetch("/api/models", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...input,
      // `null` means "use the key already saved in this browser".
      api_key: input.api_key ?? readWebConfig().api_key,
    }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : `Model list request failed (${response.status}).`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { models?: unknown }).models)) {
    throw new Error("The endpoint returned no model list.");
  }
  return { models: (payload as { models: string[] }).models };
}

/** The per-request override the web `/api/explain` route accepts. */
export interface WebLlmOverride {
  provider: LlmProvider;
  base_url: string;
  model: string;
  api_key: string | null;
  thinking: LlmThinking;
}

export function getWebLlmOverride(): WebLlmOverride | null {
  if (isDesktopShell()) return null;

  const config = readWebConfig();
  const isOpenAi = config.provider === "openai-compatible";
  const model = (isOpenAi ? config.openai_model : config.ollama_model).trim();
  if (!model) return null;
  if (isOpenAi && !config.api_key) return null;

  return {
    provider: config.provider,
    base_url: isOpenAi
      ? config.openai_base_url.trim() || "https://api.openai.com/v1"
      : config.ollama_base_url.trim() || "http://localhost:11434",
    model,
    api_key: isOpenAi ? config.api_key : null,
    thinking: config.thinking,
  };
}
