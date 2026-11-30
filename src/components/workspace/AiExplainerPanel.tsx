"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bug,
  GitFork,
  PanelRightClose,
  RotateCcw,
  Sparkles,
  Sparkle,
  ListTree,
  Bot,
  User,
  Loader2,
  Settings2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AiMarkdown } from "@/components/workspace/AiMarkdown";
import { LlmSettingsDialog } from "@/components/workspace/LlmSettingsDialog";
import { explainDeterministically } from "@/lib/deterministicExplainer";
import { explainInDesktopShell, isDesktopShell } from "@/lib/desktopExplainer";
import type { LlmSettingsInput, LlmSettingsView } from "@/lib/desktopSettings";
import {
  getSettings as getLlmSettings,
  getWebLlmOverride,
  listModels as listLlmModels,
  saveSettings as saveLlmSettings,
} from "@/lib/llmSettingsStore";
import { cn, dirName, uid } from "@/lib/utils";
import type {
  ChatMessage,
  ExplainMode,
  ExplainRequest,
  ExplainResponse,
  FileAnalysis,
  ImportRecord,
  SymbolInfo,
} from "@/lib/types";

const QUICK_ACTIONS: Array<{ mode: ExplainMode; label: string; icon: typeof Sparkles }> = [
  { mode: "explain", label: "Explain this file", icon: Sparkles },
  { mode: "trace", label: "Trace dependencies", icon: GitFork },
  { mode: "bugs", label: "Identify potential bugs", icon: Bug },
  { mode: "exports", label: "Summarize exports", icon: ListTree },
];

const PROVIDER_LABEL: Record<ExplainResponse["provider"], string> = {
  ollama: "Ollama local",
  "openai-compatible": "OpenAI-compatible",
  "deterministic-ast": "AST fallback",
};

function inferMode(question: string): ExplainMode {
  const value = question.toLowerCase();
  if (/\bbug|risk|issue|problem|smell|error\b/.test(value)) return "bugs";
  if (/\bexport|interface|api surface|public\b/.test(value)) return "exports";
  if (/\bdepend|import|graph|cycle|neighbor|trace\b/.test(value)) return "trace";
  return "custom";
}

function introFor(file: FileAnalysis | null, neighborCount: number): ChatMessage {
  if (!file) {
    return {
      id: uid("msg"),
      role: "assistant",
      content:
        "**No file attached** — choose a file in the explorer or click a node in the dependency graph, then I can explain its AST symbols, imports and 1-hop neighbors.",
    };
  }

  return {
    id: uid("msg"),
    role: "assistant",
    content: [
      `**Context attached** — \`${file.path}\``,
      `${file.symbols.length} symbols · ${file.imports.length} imports · ${neighborCount} neighbor file${neighborCount === 1 ? "" : "s"} are grounded in this conversation.`,
      "",
      "Pick a quick action or ask a question. Every answer cites exact locations as [file:line] that you can click to jump into the source.",
    ].join("\n"),
  };
}

interface AiExplainerPanelProps {
  projectName: string;
  file: FileAnalysis | null;
  source: string;
  symbols: SymbolInfo[];
  imports: ImportRecord[];
  neighbors: Array<{ path: string; direction: "imports" | "imported-by" }>;
  onJump: (path: string, line: number) => void;
  onClose: () => void;
}

export function AiExplainerPanel({
  projectName,
  file,
  source,
  symbols,
  imports,
  neighbors,
  onJump,
  onClose,
}: AiExplainerPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [introFor(file, neighbors.length)]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [provider, setProvider] = useState<ExplainResponse["provider"] | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llm, setLlm] = useState<LlmSettingsView | null>(null);
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contextPathRef = useRef<string | null>(file?.path ?? null);

  const loadModelOptions = useCallback((view: LlmSettingsView) => {
    if (!view.model) return;
    void listLlmModels({
      provider: view.provider_choice,
      base_url: view.base_url,
      api_key: null,
    })
      .then((list) => setModelOptions(list.models))
      .catch(() => undefined);
  }, []);

  // Settings are shared by both runtimes, so the selector row works everywhere.
  useEffect(() => {
    let cancelled = false;
    void getLlmSettings()
      .then((view) => {
        if (cancelled) return;
        setLlm(view);
        loadModelOptions(view);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadModelOptions]);

  useEffect(() => {
    if (contextPathRef.current === (file?.path ?? null)) return;
    contextPathRef.current = file?.path ?? null;
    setMessages([introFor(file, neighbors.length)]);
    setProvider(null);
    setModel(null);
    setPending(false);
  }, [file, neighbors.length]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const send = useCallback(
    async (mode: ExplainMode, label: string, question: string) => {
      if (!file || pending) return;

      const request: ExplainRequest = {
        filePath: file.path,
        question,
        mode,
        code: source,
        symbols,
        imports,
        neighbors,
      };

      const userMessage: ChatMessage = { id: uid("msg"), role: "user", content: label };
      const pendingId = uid("msg");
      setMessages((previous) => [
        ...previous,
        userMessage,
        { id: pendingId, role: "assistant", content: "", pending: true },
      ]);
      setPending(true);
      setInput("");

      try {
        let payload: ExplainResponse;

        if (isDesktopShell()) {
          // The desktop bundle has no API routes; Rust reads the provider config
          // from env, a .env next to the .exe, or ~/.codelens/config.json.
          payload = await explainInDesktopShell(request, mode);
        } else {
          const response = await fetch("/api/explain", {
            method: "POST",
            headers: { "content-type": "application/json" },
            // Browser-saved settings override the server environment for this
            // request only; the key never leaves this machine.
            body: JSON.stringify({ ...request, llm: getWebLlmOverride() }),
          });
          if (!response.ok) throw new Error(`explain route responded ${response.status}`);
          payload = (await response.json()) as ExplainResponse;
        }

        setProvider(payload.provider);
        setModel(payload.model);
        setMessages((previous) =>
          previous.map((message) =>
            message.id === pendingId
              ? { ...message, content: payload.answer, pending: false, provider: payload.provider }
              : message,
          ),
        );
      } catch {
        const fallbackMode = mode === "custom" ? inferMode(question) : mode;
        const answer = explainDeterministically(request, fallbackMode);
        setProvider("deterministic-ast");
        setModel(null);
        setMessages((previous) =>
          previous.map((message) =>
            message.id === pendingId
              ? { ...message, content: answer, pending: false, provider: "deterministic-ast" }
              : message,
          ),
        );
      } finally {
        setPending(false);
      }
    },
    [file, imports, neighbors, pending, source, symbols],
  );

  const handleSubmit = (): void => {
    const question = input.trim();
    if (!question || !file || pending) return;
    void send(inferMode(question), question, question);
  };

  const reset = (): void => {
    setMessages([introFor(file, neighbors.length)]);
    setProvider(null);
    setModel(null);
  };

  const persistSettings = useCallback(
    async (view: LlmSettingsView, patch: Partial<LlmSettingsInput>) => {
      try {
        const next = await saveLlmSettings({
          provider: view.provider_choice,
          ollama_base_url: view.ollama_base_url,
          ollama_model: view.ollama_model,
          openai_base_url: view.openai_base_url,
          openai_model: view.openai_model,
          api_key: null,
          thinking: view.thinking,
          ...patch,
        });
        setLlm(next);
      } catch {
        // Keep the previous selection; the dialog surfaces configuration errors.
      }
    },
    [],
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-panel">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-edge px-3">
        <div className="grid h-6 w-6 place-items-center rounded border border-accent/25 bg-accent/10">
          <Sparkle className="h-3 w-3 text-accent" />
        </div>
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium leading-tight text-ink">AI Explainer</p>
          <p className="truncate font-mono text-[9px] leading-tight text-faint">{projectName}</p>
        </div>
        <Badge variant={provider === "deterministic-ast" || !provider ? "muted" : "emerald"} className="ml-auto">
          <span
            className={cn(
              "h-1 w-1 rounded-full",
              provider === "deterministic-ast" || !provider ? "bg-zinc-500" : "bg-emerald",
            )}
          />
          {provider ? PROVIDER_LABEL[provider] : "ready"}
        </Badge>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setSettingsOpen(true)}
          aria-label="AI model settings"
          title="AI model and thinking settings"
        >
          <Settings2 className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={reset} aria-label="Reset conversation" title="Reset conversation">
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close AI panel" className="xl:hidden">
          <PanelRightClose className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-b border-edge-soft px-3 py-1.5">
        <select
          aria-label="Model"
          value={llm?.model ?? ""}
          onChange={(event) => {
            if (!llm) return;
            const value = event.target.value;
            void persistSettings(
              llm,
              llm.provider_choice === "ollama" ? { ollama_model: value } : { openai_model: value },
            );
          }}
          disabled={!llm}
          title={llm?.base_url ? `Endpoint: ${llm.base_url}` : "No endpoint configured"}
          className="h-6 min-w-0 flex-1 truncate rounded border border-edge bg-elevated px-1.5 font-mono text-[9.5px] text-muted outline-none transition-colors hover:border-zinc-600 focus:border-accent/50 disabled:opacity-50"
        >
          {llm?.model ? null : <option value="">No model — open settings</option>}
          {llm?.model ? <option value={llm.model}>{llm.model}</option> : null}
          {modelOptions
            .filter((option) => option !== llm?.model)
            .map((option) => (
              <option key={option} value={option} className="bg-panel">
                {option}
              </option>
            ))}
        </select>
        <select
          aria-label="Thinking level"
          value={llm?.thinking ?? "off"}
          onChange={(event) => {
            if (!llm) return;
            void persistSettings(llm, {
              thinking: event.target.value as LlmSettingsInput["thinking"],
            });
          }}
          disabled={!llm}
          title="Reasoning effort / think"
          className="h-6 shrink-0 rounded border border-edge bg-elevated px-1 font-mono text-[9.5px] text-muted outline-none transition-colors hover:border-zinc-600 focus:border-accent/50 disabled:opacity-50"
        >
          <option value="off" className="bg-panel">think off</option>
          <option value="low" className="bg-panel">think low</option>
          <option value="medium" className="bg-panel">think med</option>
          <option value="high" className="bg-panel">think high</option>
        </select>
      </div>

      {file ? (
        <div className="shrink-0 border-b border-edge-soft px-3 py-2">
          <div className="flex items-center gap-1.5">
            <Badge variant="accent" className="max-w-full truncate">
              {dirName(file.path)}/
            </Badge>
            <span className="truncate font-mono text-[10px] text-muted">{file.path.split("/").pop()}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[9px] text-faint">
            <span className="rounded bg-white/[0.04] px-1.5 py-0.5">{symbols.length} symbols</span>
            <span className="rounded bg-white/[0.04] px-1.5 py-0.5">{imports.length} imports</span>
            <span className="rounded bg-white/[0.04] px-1.5 py-0.5">{neighbors.length} neighbors</span>
            <span className="rounded bg-emerald/10 px-1.5 py-0.5 text-emerald/80">RAG context locked</span>
          </div>
        </div>
      ) : null}

      <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {messages.map((message) => (
          <div key={message.id} className="animate-fade-up">
            <div className="mb-1.5 flex items-center gap-1.5">
              {message.role === "assistant" ? (
                <Bot className="h-3 w-3 text-accent" />
              ) : (
                <User className="h-3 w-3 text-faint" />
              )}
              <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
                {message.role === "assistant" ? "CodeLens AI" : "You"}
              </span>
              {message.provider && (
                <span className="ml-auto font-mono text-[8.5px] text-faint">
                  {PROVIDER_LABEL[message.provider]}
                </span>
              )}
            </div>

            {message.role === "user" ? (
              <div className="rounded-lg rounded-tl-sm border border-accent/15 bg-accent/[0.06] px-3 py-2 text-[11.5px] text-zinc-300">
                {message.content}
              </div>
            ) : message.pending ? (
              <div className="flex items-center gap-2 rounded-lg border border-edge bg-[#0C0C0F] px-3 py-2.5 text-[11px] text-faint">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                Retrieving AST context and composing explanation
                <span className="caret-blink">…</span>
              </div>
            ) : (
              <div className="rounded-lg rounded-tl-sm border border-edge bg-[#0C0C0F] px-3 py-2.5">
                <AiMarkdown content={message.content} onJump={onJump} />
              </div>
            )}
          </div>
        ))}

        {model && (
          <p className="text-center font-mono text-[8.5px] text-faint">
            generated with {model} · grounded in {symbols.length} AST symbols
          </p>
        )}
      </div>

      <div className="shrink-0 border-t border-edge px-3 pb-3 pt-2">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.mode}
                type="button"
                disabled={!file || pending}
                onClick={() => file && void send(action.mode, action.label, action.label)}
                className="flex items-center gap-1.5 rounded-full border border-edge bg-elevated px-2.5 py-1 text-[10px] text-muted transition-colors hover:border-accent/35 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="h-3 w-3" />
                {action.label}
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-edge bg-[#0C0C0F] p-2 focus-within:border-accent/40">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            rows={2}
            disabled={!file || pending}
            placeholder={file ? `Ask about ${file.path.split("/").pop()}…` : "Select a file to begin"}
            className="max-h-28 min-h-[42px] w-full resize-none bg-transparent px-1 text-[11.5px] leading-relaxed text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed"
            aria-label="Ask the AI explainer"
          />
          <div className="flex items-center justify-between pt-1">
            <span className="font-mono text-[8.5px] text-faint">
              Enter to send · Shift+Enter newline
            </span>
            <Button
              variant="solid"
              size="icon-sm"
              onClick={handleSubmit}
              disabled={!input.trim() || !file || pending}
              aria-label="Send question"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <p className="mt-1.5 text-center font-mono text-[8.5px] leading-relaxed text-faint">
          Grounded in source, symbols and 1-hop neighbors. Works without an LLM.
        </p>
      </div>

      <LlmSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(view) => {
          setLlm(view);
          loadModelOptions(view);
        }}
      />
    </div>
  );
}
