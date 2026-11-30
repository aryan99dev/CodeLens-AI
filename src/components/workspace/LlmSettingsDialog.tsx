"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Loader2, Plug, RefreshCw, Server, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LlmProvider, LlmSettingsView, LlmThinking } from "@/lib/desktopSettings";
import {
  getSettings as getLlmSettings,
  listModels as listLlmModels,
  saveSettings as saveLlmSettings,
} from "@/lib/llmSettingsStore";
import { cn } from "@/lib/utils";

interface LlmSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Lets the AI panel refresh its model/thinking selectors after a save. */
  onSaved?: (view: LlmSettingsView) => void;
}

const PROVIDERS: Array<{ value: LlmProvider; label: string; icon: typeof Server; hint: string }> = [
  { value: "ollama", label: "Ollama", icon: Server, hint: "Local model on your machine" },
  { value: "openai-compatible", label: "API", icon: Plug, hint: "OpenAI, OpenRouter, Groq, LM Studio…" },
];

const API_PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "" },
  { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "" },
  { label: "LM Studio", baseUrl: "http://localhost:1234/v1", model: "" },
  { label: "vLLM", baseUrl: "http://localhost:8000/v1", model: "" },
];

const THINKING_OPTIONS: Array<{ value: LlmThinking; label: string; hint: string }> = [
  { value: "off", label: "Off", hint: "Answer immediately" },
  { value: "low", label: "Low", hint: "Short reasoning pass" },
  { value: "medium", label: "Med", hint: "Balanced reasoning" },
  { value: "high", label: "High", hint: "Deepest reasoning" },
];

export function LlmSettingsDialog({ open, onClose, onSaved }: LlmSettingsDialogProps) {
  const [settings, setSettings] = useState<LlmSettingsView | null>(null);
  const [provider, setProvider] = useState<LlmProvider>("ollama");
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState("");
  const [ollamaModel, setOllamaModel] = useState("");
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState("");
  const [openaiModel, setOpenaiModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [thinking, setThinking] = useState<LlmThinking>("off");
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    setJustSaved(false);
    setApiKey("");
    setClearKey(false);
    setModels([]);
    setModelsError(null);

    void getLlmSettings()
      .then((view) => {
        if (cancelled) return;
        setSettings(view);
        setProvider(view.provider_choice);
        setOllamaBaseUrl(view.ollama_base_url);
        setOllamaModel(view.ollama_model);
        setOpenaiBaseUrl(view.openai_base_url);
        setOpenaiModel(view.openai_model);
        setThinking(view.thinking);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  const loadModels = useCallback(async () => {
    if (loadingModels) return;
    setLoadingModels(true);
    setModelsError(null);
    try {
      const result = await listLlmModels({
        provider,
        base_url: provider === "ollama" ? ollamaBaseUrl.trim() : openaiBaseUrl.trim(),
        api_key: apiKey.trim() ? apiKey.trim() : null,
      });
      setModels(result.models);
    } catch (cause) {
      setModelsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingModels(false);
    }
  }, [apiKey, loadingModels, ollamaBaseUrl, openaiBaseUrl, provider]);

  const save = useCallback(async () => {
    if (busy) return;

    const model = provider === "ollama" ? ollamaModel.trim() : openaiModel.trim();
    if (!model) {
      setError(provider === "ollama" ? "Pick or enter an Ollama model name." : "Pick or enter a model name.");
      return;
    }
    const hasSavedKey = Boolean(settings?.has_api_key) && !clearKey;
    if (provider === "openai-compatible" && !hasSavedKey && !apiKey.trim()) {
      setError("Enter an API key for this endpoint.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const view = await saveLlmSettings({
        provider,
        ollama_base_url: ollamaBaseUrl.trim(),
        ollama_model: ollamaModel.trim(),
        openai_base_url: openaiBaseUrl.trim(),
        openai_model: openaiModel.trim(),
        api_key: clearKey ? "" : apiKey.trim() ? apiKey.trim() : null,
        thinking,
      });
      setSettings(view);
      setApiKey("");
      setClearKey(false);
      setJustSaved(true);
      onSaved?.(view);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [
    apiKey,
    busy,
    clearKey,
    ollamaBaseUrl,
    ollamaModel,
    openaiBaseUrl,
    openaiModel,
    onSaved,
    provider,
    settings?.has_api_key,
    thinking,
  ]);

  if (!open || typeof document === "undefined") return null;

  const isOllama = provider === "ollama";
  const keyStored = Boolean(settings?.has_api_key) && !clearKey;
  const providerLabel = isOllama ? "Ollama local" : "API endpoint";
  const selectedModel = isOllama ? ollamaModel : openaiModel;
  const setSelectedModel = isOllama ? setOllamaModel : setOpenaiModel;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI model settings"
    >
      <button
        type="button"
        aria-label="Close settings"
        className="absolute inset-0 cursor-default bg-black/65 backdrop-blur-[3px]"
        onClick={onClose}
      />

      <div className="relative flex max-h-[88vh] w-full max-w-[440px] flex-col overflow-hidden rounded-xl border border-edge bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.65)]">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-edge px-3.5">
          <div className="grid h-6 w-6 place-items-center rounded border border-accent/25 bg-accent/10">
            <Plug className="h-3 w-3 text-accent" />
          </div>
          <div className="min-w-0">
            <p className="text-[11.5px] font-medium leading-tight text-ink">AI model</p>
            <p className="font-mono text-[9px] leading-tight text-faint">{providerLabel}</p>
          </div>
          <Badge variant={settings?.error ? "amber" : "emerald"} className="ml-auto">
            <span
              className={cn("h-1 w-1 rounded-full", settings?.error ? "bg-amber" : "bg-emerald")}
            />
            {settings?.error ? "not configured" : "ready"}
          </Badge>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close settings">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="thin-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3.5 py-3">
          <div className="grid grid-cols-2 gap-1.5">
            {PROVIDERS.map((option) => {
              const Icon = option.icon;
              const active = provider === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setProvider(option.value);
                    setError(null);
                    setJustSaved(false);
                    setModels([]);
                    setModelsError(null);
                  }}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors",
                    active
                      ? "border-accent/40 bg-accent/10"
                      : "border-edge bg-[#0C0C0F] hover:border-zinc-600",
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon className={cn("h-3.5 w-3.5", active ? "text-accent" : "text-faint")} />
                    <span className={cn("text-[11px]", active ? "text-accent" : "text-muted")}>
                      {option.label}
                    </span>
                  </span>
                  <span className="font-mono text-[8.5px] leading-tight text-faint">{option.hint}</span>
                </button>
              );
            })}
          </div>

          {isOllama ? (
            <label className="block">
              <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-faint">
                Base URL
              </span>
              <Input
                value={ollamaBaseUrl}
                onChange={(event) => setOllamaBaseUrl(event.target.value)}
                placeholder="http://localhost:11434"
                spellCheck={false}
                autoComplete="off"
              />
            </label>
          ) : (
            <>
              <div>
                <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-faint">
                  Provider preset — any OpenAI-compatible API works
                </span>
                <div className="flex flex-wrap gap-1">
                  {API_PRESETS.map((preset) => {
                    const active = openaiBaseUrl.trim().replace(/\/$/, "") === preset.baseUrl;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setOpenaiBaseUrl(preset.baseUrl);
                          if (preset.model && !openaiModel.trim()) setOpenaiModel(preset.model);
                          setModels([]);
                          setModelsError(null);
                          setJustSaved(false);
                        }}
                        aria-pressed={active}
                        className={cn(
                          "rounded-full border px-2 py-0.5 font-mono text-[9px] transition-colors",
                          active
                            ? "border-accent/40 bg-accent/10 text-accent"
                            : "border-edge bg-[#0C0C0F] text-faint hover:border-zinc-600 hover:text-muted",
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="block">
                <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-faint">
                  Base URL
                </span>
                <Input
                  value={openaiBaseUrl}
                  onChange={(event) => setOpenaiBaseUrl(event.target.value)}
                  placeholder="https://api.openai.com/v1"
                  spellCheck={false}
                  autoComplete="off"
                />
                <span className="mt-1 block font-mono text-[8.5px] leading-relaxed text-faint">
                  Any OpenAI-compatible endpoint — the path <span className="text-muted">/chat/completions</span>{" "}
                  is appended.
                </span>
              </label>
            </>
          )}

          <div className="block">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-wider text-faint">Model</span>
              <button
                type="button"
                onClick={() => void loadModels()}
                disabled={loadingModels}
                className="flex items-center gap-1 font-mono text-[9px] text-faint underline decoration-dotted transition-colors hover:text-accent disabled:opacity-50"
              >
                {loadingModels ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-2.5 w-2.5" />
                )}
                load from endpoint
              </button>
            </div>
            <Input
              value={selectedModel}
              onChange={(event) => {
                setSelectedModel(event.target.value);
                setJustSaved(false);
              }}
              placeholder={isOllama ? "llama3.2" : "gpt-4o-mini"}
              spellCheck={false}
              autoComplete="off"
              list={models.length > 0 ? "llm-model-options" : undefined}
            />
            <datalist id="llm-model-options">
              {models.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {models.length > 0 ? (
              <select
                aria-label="Installed models"
                value={models.includes(selectedModel) ? selectedModel : ""}
                onChange={(event) => {
                  if (!event.target.value) return;
                  setSelectedModel(event.target.value);
                  setJustSaved(false);
                }}
                className="mt-1 h-7 w-full rounded-md border border-edge bg-elevated px-2 font-mono text-[10px] text-ink outline-none focus:border-accent/50"
              >
                <option value="">{models.length} models available — pick one</option>
                {models.map((name) => (
                  <option key={name} value={name} className="bg-panel">
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="mt-1 block font-mono text-[8.5px] leading-relaxed text-faint">
                {isOllama
                  ? "Any pulled model works. Pull it first: ollama pull qwen2.5-coder:7b"
                  : "Type any model id the endpoint serves, or load the list from the endpoint."}
              </span>
            )}
            {modelsError ? (
              <span className="mt-1 block font-mono text-[8.5px] leading-relaxed text-amber/90">
                {modelsError}
              </span>
            ) : null}
          </div>

          {!isOllama ? (
            <label className="block">
              <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-faint">
                API key
              </span>
              <Input
                type="password"
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  if (event.target.value) setClearKey(false);
                }}
                placeholder={keyStored ? "•••••••• saved — leave blank to keep" : "sk-…"}
                spellCheck={false}
                autoComplete="off"
              />
              <span className="mt-1 flex items-center gap-2 font-mono text-[8.5px] leading-relaxed text-faint">
                {keyStored ? (
                  <>
                    <span className="text-emerald">key stored</span>
                    <button
                      type="button"
                      onClick={() => {
                        setClearKey(true);
                        setApiKey("");
                      }}
                      className="text-faint underline decoration-dotted hover:text-red-300"
                    >
                      remove
                    </button>
                  </>
                ) : (
                  <>Stored on this machine only, never in the app bundle.</>
                )}
              </span>
            </label>
          ) : null}

          <div>
            <span className="mb-1 block font-mono text-[9px] uppercase tracking-wider text-faint">
              Thinking
            </span>
            <div className="grid grid-cols-4 gap-1">
              {THINKING_OPTIONS.map((option) => {
                const active = thinking === option.value;
                const unsupported = isOllama && option.value !== "off" && option.value !== "low";
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setThinking(option.value);
                      setJustSaved(false);
                    }}
                    aria-pressed={active}
                    title={option.hint}
                    className={cn(
                      "rounded-md border px-1 py-1 font-mono text-[9.5px] transition-colors",
                      active
                        ? "border-accent/40 bg-accent/10 text-accent"
                        : "border-edge bg-[#0C0C0F] text-faint hover:border-zinc-600 hover:text-muted",
                      unsupported && !active && "opacity-50",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <span className="mt-1 block font-mono text-[8.5px] leading-relaxed text-faint">
              {isOllama
                ? "Sent as think: true. Ollama models expose on/off, so Low, Med and High behave the same."
                : "Sent as reasoning_effort. Supported by OpenAI reasoning models, OpenRouter, Groq and others; ignored or rejected elsewhere."}
            </span>
          </div>

          {settings?.env_overrides.length ? (
            <p className="flex items-start gap-1.5 rounded-md border border-amber/25 bg-amber/[0.07] px-2 py-1.5 font-mono text-[8.5px] leading-relaxed text-amber/90">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
              <span>
                {settings.env_overrides.join(", ")} come from the environment and override this file.
              </span>
            </p>
          ) : null}

          {error ? (
            <p className="rounded-md border border-red-500/25 bg-red-500/[0.07] px-2 py-1.5 text-[10px] leading-relaxed text-red-300">
              {error}
            </p>
          ) : null}

          {settings?.error && !error ? (
            <p className="rounded-md border border-edge bg-white/[0.02] px-2 py-1.5 text-[10px] leading-relaxed text-faint">
              {settings.error}
            </p>
          ) : null}

          {justSaved && settings ? (
            <p className="flex items-center gap-1.5 font-mono text-[9px] text-emerald">
              <Check className="h-3 w-3" />
              saved · next question uses {settings.model || "the configured model"}
              {settings.thinking !== "off" ? ` · thinking ${settings.thinking}` : ""}
            </p>
          ) : null}
        </div>

        <div className="shrink-0 border-t border-edge px-3.5 py-2.5">
          <p
            className="truncate font-mono text-[8px] text-faint"
            title={settings?.config_path ?? ""}
          >
            {settings?.config_path ?? "~/.codelens/config.json"}
          </p>
          <div className="mt-2 flex items-center justify-end gap-1.5">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button variant="solid" size="sm" onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
