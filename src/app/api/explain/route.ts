import { NextResponse } from "next/server";
import {
  buildPrompt,
  explainDeterministically,
} from "@/lib/deterministicExplainer";
import type {
  ExplainMode,
  ExplainRequest,
  ExplainResponse,
  ImportRecord,
  SymbolInfo,
} from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODES: ExplainMode[] = ["explain", "trace", "bugs", "exports", "custom"];
const MAX_CODE_CHARS = 60_000;
const LLM_TIMEOUT_MS = 25_000;

interface RawBody {
  filePath?: unknown;
  question?: unknown;
  mode?: unknown;
  code?: unknown;
  symbols?: unknown;
  imports?: unknown;
  neighbors?: unknown;
  /** Settings saved in the browser; overrides the server environment. */
  llm?: unknown;
}

type ThinkingLevel = "off" | "low" | "medium" | "high";

interface LlmConfig {
  provider: "ollama" | "openai-compatible";
  baseUrl: string;
  model: string;
  apiKey: string | null;
  thinking: ThinkingLevel;
}

const THINKING_LEVELS: ThinkingLevel[] = ["off", "low", "medium", "high"];

function readThinking(value: unknown): ThinkingLevel {
  return THINKING_LEVELS.includes(value as ThinkingLevel) ? (value as ThinkingLevel) : "off";
}

/** Browser-saved settings for this one request; nothing is persisted server-side. */
function resolveOverride(value: unknown): LlmConfig | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const provider = record.provider === "ollama" ? "ollama" : record.provider === "openai-compatible" ? "openai-compatible" : null;
  if (!provider) return null;

  const model = typeof record.model === "string" ? record.model.trim().slice(0, 200) : "";
  if (!model) return null;

  const fallback = provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1";
  const baseUrl = (typeof record.base_url === "string" && record.base_url.trim()
    ? record.base_url.trim()
    : fallback
  ).replace(/\/$/, "");
  if (!/^https?:\/\//i.test(baseUrl)) return null;

  const apiKey = typeof record.api_key === "string" ? record.api_key.trim().slice(0, 500) : "";
  if (provider === "openai-compatible" && !apiKey) return null;

  return {
    provider,
    baseUrl,
    model,
    apiKey: provider === "openai-compatible" ? apiKey : null,
    thinking: readThinking(record.thinking),
  };
}

function resolveLlmConfig(override: unknown): LlmConfig | null {
  const fromBrowser = resolveOverride(override);
  if (fromBrowser) return fromBrowser;

  const thinking = readThinking(process.env.CODELENS_THINKING?.toLowerCase());
  const openAiKey = process.env.OPENAI_API_KEY;
  if (openAiKey) {
    return {
      provider: "openai-compatible",
      baseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      apiKey: openAiKey,
      thinking,
    };
  }

  if (process.env.OLLAMA_MODEL || process.env.OLLAMA_BASE_URL) {
    return {
      provider: "ollama",
      baseUrl: (process.env.OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/$/, ""),
      model: process.env.OLLAMA_MODEL ?? "llama3.2",
      apiKey: null,
      thinking,
    };
  }

  return null;
}

function toSymbols(value: unknown): SymbolInfo[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.name !== "string" || typeof record.startLine !== "number") return [];
    return [
      {
        id: typeof record.id === "string" ? record.id : String(record.name),
        name: record.name.slice(0, 120),
        kind: typeof record.kind === "string" ? (record.kind as SymbolInfo["kind"]) : "function",
        filePath: typeof record.filePath === "string" ? record.filePath : "",
        startLine: record.startLine,
        endLine: typeof record.endLine === "number" ? record.endLine : record.startLine,
        signature: typeof record.signature === "string" ? record.signature.slice(0, 300) : "",
        exported: Boolean(record.exported),
      },
    ];
  });
}

function toImports(value: unknown): ImportRecord[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.source !== "string") return [];
    return [
      {
        source: record.source.slice(0, 300),
        resolvedPath: typeof record.resolvedPath === "string" ? record.resolvedPath : null,
        importedNames: Array.isArray(record.importedNames)
          ? record.importedNames.filter((name): name is string => typeof name === "string").slice(0, 40)
          : [],
        isExternal: Boolean(record.isExternal),
        isTypeOnly: Boolean(record.isTypeOnly),
        line: typeof record.line === "number" ? record.line : 1,
      },
    ];
  });
}

async function callOllama(config: LlmConfig, prompt: string): Promise<string> {
  const payload: Record<string, unknown> = {
    model: config.model,
    prompt,
    stream: false,
    options: { temperature: 0.2 },
  };
  if (config.thinking !== "off") payload.think = true;

  const response = await fetch(`${config.baseUrl}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama responded ${response.status}`);
  const data = (await response.json()) as { response?: unknown };
  if (typeof data.response !== "string" || !data.response.trim()) {
    throw new Error("Ollama returned an empty response");
  }
  return data.response.trim();
}

async function callOpenAiCompatible(config: LlmConfig, prompt: string): Promise<string> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey ?? ""}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      ...(config.thinking !== "off" ? { reasoning_effort: config.thinking } : {}),
      messages: [
        {
          role: "system",
          content:
            "You are CodeLens AI, a codebase explanation assistant. Answer only from the provided context and cite locations as [filePath:line].",
        },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`LLM endpoint responded ${response.status}`);
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("LLM returned an empty response");
  return content.trim();
}

export async function POST(request: Request): Promise<NextResponse<ExplainResponse | { error: string }>> {
  let body: RawBody;
  try {
    body = (await request.json()) as RawBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const filePath = typeof body.filePath === "string" ? body.filePath.slice(0, 512) : "";
  const code = typeof body.code === "string" ? body.code.slice(0, MAX_CODE_CHARS) : "";
  if (!filePath || !code) {
    return NextResponse.json({ error: "`filePath` and `code` are required." }, { status: 422 });
  }

  const rawMode = typeof body.mode === "string" ? body.mode : "explain";
  const mode: ExplainMode = MODES.includes(rawMode as ExplainMode) ? (rawMode as ExplainMode) : "custom";
  const question = typeof body.question === "string" ? body.question.slice(0, 1600) : "";

  const explainRequest: ExplainRequest = {
    filePath,
    question,
    mode,
    code,
    symbols: toSymbols(body.symbols),
    imports: toImports(body.imports),
    neighbors: Array.isArray(body.neighbors)
      ? body.neighbors.slice(0, 40).flatMap((entry) => {
          if (typeof entry !== "object" || entry === null) return [];
          const record = entry as Record<string, unknown>;
          if (typeof record.path !== "string") return [];
          return [
            {
              path: record.path.slice(0, 512),
              direction: record.direction === "imported-by" ? ("imported-by" as const) : ("imports" as const),
            },
          ];
        })
      : [],
  };

  const startedAt = Date.now();
  const fallbackAnswer = explainDeterministically(explainRequest, mode);
  const config = resolveLlmConfig(body.llm);

  if (config) {
    try {
      const prompt = buildPrompt(explainRequest, mode);
      const answer =
        config.provider === "ollama"
          ? await callOllama(config, prompt)
          : await callOpenAiCompatible(config, prompt);

      return NextResponse.json({
        answer,
        provider: config.provider,
        model: config.model,
        elapsedMs: Date.now() - startedAt,
      });
    } catch {
      // Fall through to the deterministic AST answer so the assistant always responds.
    }
  }

  return NextResponse.json({
    answer: fallbackAnswer,
    provider: "deterministic-ast",
    model: null,
    elapsedMs: Date.now() - startedAt,
  });
}
