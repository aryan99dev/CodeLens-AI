import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const MODEL_LIST_TIMEOUT_MS = 12_000;

interface ModelListBody {
  provider?: unknown;
  base_url?: unknown;
  api_key?: unknown;
}

function readString(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: ModelListBody;
  try {
    body = (await request.json()) as ModelListBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const provider = readString(body.provider, 40);
  if (provider !== "ollama" && provider !== "openai-compatible") {
    return NextResponse.json({ error: "Unsupported provider." }, { status: 422 });
  }

  const fallback = provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1";
  const baseUrl = (readString(body.base_url, 500) || fallback).replace(/\/$/, "");
  if (!/^https?:\/\//i.test(baseUrl)) {
    return NextResponse.json({ error: "Base URL must start with http:// or https://." }, { status: 422 });
  }
  const apiKey = readString(body.api_key, 500);

  if (provider === "openai-compatible" && !apiKey) {
    return NextResponse.json(
      { error: "Add the API key first, then load the model list from this endpoint." },
      { status: 422 },
    );
  }

  const url = provider === "ollama" ? `${baseUrl}/api/tags` : `${baseUrl}/models`;

  try {
    const response = await fetch(url, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : undefined,
      signal: AbortSignal.timeout(MODEL_LIST_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.json(
        { error: `The endpoint responded ${response.status}. Check the base URL and key.` },
        { status: 502 },
      );
    }

    const payload = (await response.json()) as {
      models?: Array<{ name?: unknown }>;
      data?: Array<{ id?: unknown }>;
    };

    const models = provider === "ollama"
      ? (payload.models ?? []).flatMap((entry) =>
          typeof entry.name === "string" ? [entry.name] : [],
        )
      : (payload.data ?? []).flatMap((entry) => (typeof entry.id === "string" ? [entry.id] : []));

    const unique = [...new Set(models)].sort();
    if (unique.length === 0) {
      return NextResponse.json(
        { error: "The endpoint returned no models. Check the base URL and key." },
        { status: 502 },
      );
    }

    return NextResponse.json({ models: unique.slice(0, 500) });
  } catch {
    return NextResponse.json(
      { error: `Could not reach ${url}. Is the provider running and reachable?` },
      { status: 502 },
    );
  }
}
