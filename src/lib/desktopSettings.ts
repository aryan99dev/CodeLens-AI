import { invoke } from "@tauri-apps/api/core";

export type LlmProvider = "ollama" | "openai-compatible";

/** `off` disables reasoning; the levels map to reasoning_effort / think. */
export type LlmThinking = "off" | "low" | "medium" | "high";

export interface LlmSettingsView {
  /** Provider that will actually be used for the next request, or "none". */
  provider: LlmProvider | "none";
  /** Provider saved in the settings dialog. */
  provider_choice: LlmProvider;
  /** Effective model for the resolved provider. */
  model: string;
  /** Effective base URL for the resolved provider. */
  base_url: string;
  has_api_key: boolean;
  /** Path of the file the dialog writes to. */
  config_path: string;
  /** Setting names supplied by env / sibling .env, which override the file. */
  env_overrides: string[];
  ollama_base_url: string;
  ollama_model: string;
  openai_base_url: string;
  openai_model: string;
  thinking: LlmThinking;
  /** Why nothing is configured yet, when the Rust side reports a problem. */
  error: string | null;
}

export interface LlmSettingsInput {
  provider: LlmProvider;
  ollama_base_url: string;
  ollama_model: string;
  openai_base_url: string;
  openai_model: string;
  /** `null` keeps the stored key, an empty string removes it. */
  api_key: string | null;
  thinking: LlmThinking;
}

export interface LlmModelList {
  models: string[];
}

export function getLlmSettings(): Promise<LlmSettingsView> {
  return invoke<LlmSettingsView>("get_llm_settings");
}

export function saveLlmSettings(input: LlmSettingsInput): Promise<LlmSettingsView> {
  return invoke<LlmSettingsView>("save_llm_settings", { input });
}

/**
 * Asks the configured endpoint for the models it serves: Ollama `/api/tags`,
 * or `/models` on any OpenAI-compatible API (OpenAI, OpenRouter, Groq, LM Studio…).
 */
export function listLlmModels(input: {
  provider: LlmProvider;
  base_url: string;
  api_key: string | null;
}): Promise<LlmModelList> {
  return invoke<LlmModelList>("list_models", { input });
}
