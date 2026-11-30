<div align="center">

<img src="docs/screenshots/workspace-split.png" alt="CodeLens AI workspace showing a dependency graph above a source file and an AI explainer panel" width="100%" />

<h1>CodeLens AI</h1>

<p><strong>Point it at a TypeScript codebase. See what connects to what, and ask why.</strong></p>

<p>
  <img alt="Next.js 14" src="https://img.shields.io/badge/Next.js-14.2-000?logo=nextdotjs&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white" />
  <img alt="React Flow" src="https://img.shields.io/badge/React_Flow-12-FF0072" />
  <img alt="LLM optional" src="https://img.shields.io/badge/LLM-optional-10B981" />
  <img alt="No API key required" src="https://img.shields.io/badge/API_key-not_required-38BDF8" />
</p>

<p>A local-first codebase intelligence workspace. Drop in a <code>.zip</code>, get an AST-built dependency graph, browse symbols with real line ranges, and ask questions that are grounded in the actual source — not guesses.</p>

</div>

---

## What it does

CodeLens indexes a TypeScript/JavaScript project, builds a model of its structure, and gives you four ways to look at it:

- **Dependency graph** — every file is a node; imports are edges. Circular dependencies are detected and highlighted in amber.
- **Source inspector** — syntax highlighting, clickable imports, symbol badges, and jump-to-line from anywhere.
- **Symbol search** — one search over definitions, usages, and files (`⌘K` / `Ctrl K`).
- **Grounded AI explainer** — answers built from the current file, its symbols, imports, and immediate neighbours. Every claim can cite a line.

No sign-up, no cloud project, no index to wait for. The two bundled sample repositories load instantly; your own archives are parsed locally.

> **The important design decision:** static analysis is the source of truth. The graph, symbols, and citations come from the TypeScript compiler, not from a language model. The model only explains facts that were already extracted.

---

## See it

### Workspace

The three-pane layout: file explorer and symbol outline on the left, graph and code in the centre, the explainer on the right.

<img src="docs/screenshots/workspace-split.png" alt="Split view with explorer, dependency graph, code viewer and AI panel" width="100%" />

### Dependency graph

Hierarchical or radial layout. Selecting a file dims everything that is not directly connected. External packages are dashed amber nodes on the edge of the graph.

<img src="docs/screenshots/graph.png" alt="Full dependency graph with internal and external nodes" width="100%" />

### Inspector

A focused reading mode: the full file, line numbers, import links, and inline symbol badges.

<img src="docs/screenshots/inspector.png" alt="Code inspector view with syntax highlighting and symbol badges" width="100%" />

### AI explainer

Quick actions or a free-form question. The panel shows the attached context (`1 symbol · 6 imports · 7 neighbours`) and renders citations as clickable `[file:line]` links.

<img src="docs/screenshots/ai-explainer.png" alt="AI explainer answering a question with clickable citations" width="100%" />

### Search

Searches definitions, usages, and files together; keyboard-first.

<img src="docs/screenshots/search.png" alt="Symbol search modal with results" width="100%" />

---

## Quick start

**Requirements:** Node.js 18.17 or newer, npm, and a modern browser. That's it — no database, no API key, no Docker.

```bash
git clone <your-fork-url> codelens
cd codelens
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On launch the workspace shows the structure of the bundled `codelens-core-engine` and a prompt asks you to import your own project.

To load your own code, click **Choose .zip** (or **Load .zip** later) or drag an archive anywhere onto the window. There is no archive size cap, and an imported build is kept until you press **Close build** — closing the app or the browser does not delete it. You do not need to configure an LLM — the app works end to end without one.

Production build:

```bash
npm run build
npm start
```

> If you previously ran a build with another Next.js version and see a missing vendor chunk, delete `.next` and rebuild. This project pins Next 14.2.35.

### Windows desktop app

The same UI is available as a native Windows window through **Tauri v2**. The web app keeps its API routes; the desktop build exports the frontend statically and calls a small Rust command for LLM requests instead.

```bash
npm install
npm run desktop:dev     # Tauri window against the Next.js dev server
npm run build:exe       # .exe + NSIS installer
```

Outputs (collected by the build script):

- `dist/codelens-ai.exe` — portable application binary.
- `dist/codelens-ai-setup.exe` — per-user NSIS installer.

The first desktop build downloads the Rust dependency graph and takes several minutes. The packaged app does not need Node.js; it uses the WebView2 runtime included with current Windows versions.

> Building on Windows requires Rust, the **MSVC** toolchain, and Visual Studio Build Tools with the C++ desktop workload and Windows SDK. The GitHub workflow uses `windows-latest`, which provides all of these.

---

## How it works

```mermaid
flowchart LR
  A["ZIP / sample repo"] --> B["Guards<br/>paths · size · file types"]
  B --> C["Parser<br/>TS Compiler API or browser fallback"]
  C --> D["Extract<br/>symbols · imports · exports"]
  D --> E["Resolve<br/>relative paths · external packages"]
  E --> F["Analyse<br/>Tarjan SCC cycles · usages · metrics"]
  F --> G["Workspace<br/>React Flow graph · outline · citations"]
  G --> H["Explain<br/>LLM if configured, AST otherwise"]
```

**1. Ingest.** A ZIP is opened in the browser with JSZip. Before a single file is extracted, entries are checked for traversal (`../`), absolute paths, drive letters, and NUL bytes. Generated folders and lockfiles are skipped. There is no compressed or decompressed archive cap; the limits are 2000 indexed files and 512 KB per file. A declared-size check rejects zip bombs before materialising large entries. Only `.js`, `.jsx`, `.ts`, and `.tsx` are indexed. The imported build is persisted in IndexedDB (the desktop webview keeps it across restarts) and only removed by **Close build**.

**2. Parse.** Uploaded projects of up to 400 files and 8 MB are sent to `/api/analyze`, where the TypeScript Compiler API walks each AST and records functions, classes, interfaces, types, enums, methods, and arrow functions with exact line ranges and signatures. Larger archives are parsed in the browser so the request route's body limits never reject them. If the API route is unavailable or the compiler throws on exotic syntax, the browser-side regex parser keeps the workspace functional instead of failing. The static desktop build has no API routes and always uses that browser parser for uploads.

**3. Resolve.** A shared resolver (`analyzerCore.ts`) maps relative imports to real files, handling extensions and `/index` files. Unresolved imports become synthetic `external:package` nodes. Cycles are found with Tarjan's strongly connected components algorithm, so an entire circular group is marked, not just one edge.

**4. Visualise.** `graphLayout.ts` turns the analysis into React Flow nodes in a layered left-to-right hierarchy or a radial ring. GSAP handles the entrance choreography and the edge-drawing animation. The header shows real parse metrics: files, symbols, edges, cycles, parser, and elapsed milliseconds.

**5. Explain.** `/api/explain` receives the active file's code (up to 60,000 characters), its symbols, imports, and neighbour graph. If an LLM is configured it is called with a grounding prompt; if not — or if it errors, times out, or returns nothing — a deterministic AST answer is produced from the same context. The UI never shows a dead end. In the desktop build, the webview calls the `explain_desktop` Rust command instead; the prompt and fallback are identical, but the provider request is made by Rust so API keys never enter the page.

<details>
<summary><strong>Why sample repos show “client AST”</strong></summary>

The two bundled repositories are pre-analysed in the browser for an instant first paint, so the header reads `client AST`. Archives you upload go through `/api/analyze` and normally read `TS API`. Both paths produce the same data shape and go through the same resolver; only the parser differs.
</details>

---

## The AI layer: models, parameters, and what actually runs

### The short answer

**CodeLens ships no model. It has 0 billion parameters built in.** With no configuration it uses a deterministic, AST-grounded explainer that makes no network calls. If you want natural-language answers, you connect a model yourself.

The default model name in the code is `llama3.2` — **Meta's Llama 3.2, 3 billion parameters** — but only when you run Ollama. The default hosted model name is `gpt-4o-mini`, whose parameter count OpenAI does not publish.

### Provider support

| Provider | When it is used | Configuration | Parameters |
| --- | --- | --- | --- |
| **Deterministic AST** | Always available; default when nothing else is configured | none | **0** |
| **Ollama** | When `OLLAMA_MODEL` or `OLLAMA_BASE_URL` is set | `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Whatever model you pull |
| **OpenAI-compatible** | When `OPENAI_API_KEY` is set, or when picked in the in-app Settings dialog | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Depends on the endpoint |

Any server that implements `POST /chat/completions` works, including OpenAI, OpenRouter, Groq, LM Studio, vLLM, and llama.cpp's server. The Settings dialog ships presets for those five and accepts any other base URL, so any provider can be imported. The dialog's **Model** field doubles as a selector: press **load from endpoint** and it lists the models the server actually serves (Ollama `/api/tags`, otherwise `GET /models`). The request uses `temperature: 0.2`, a 25-second timeout, and a system prompt that instructs the model to answer only from the supplied context and cite `[filePath:line]`.

The gear icon and the two selectors directly under the AI panel header (model and thinking) are available in both builds. In the packaged desktop app the web build's `/api/explain` route does not exist; the Tauri shell performs the same provider selection and request from Rust, reading configuration at runtime, and only tells the webview whether a key is stored — never its value. In the web build the settings are stored in this browser's localStorage and sent with each `/api/explain` request as an explicit override, so no configuration file or server restart is needed.

Switching providers is a two-step affair: pick **Ollama** or **API** in the gear icon at the top of the AI panel, fill in the endpoint, choose or load a model, choose a **Thinking** level, add a key for hosted APIs, then press **Save**. The choice is written to `%USERPROFILE%\.codelens\config.json` as `CODELENS_PROVIDER` and `CODELENS_THINKING`, and applies to the very next question — no restart.

**Thinking** is forwarded only when it is not `Off`: hosted OpenAI-compatible endpoints receive `reasoning_effort` (`low`, `medium`, `high`), which OpenAI reasoning models, OpenRouter, Groq and others understand; Ollama receives `think: true`, which it treats as on/off, so Low, Med and High are equivalent there. Endpoints that reject either field fall back to the deterministic AST answer, exactly like any other provider error.

### Choosing a local model

Parameter counts and memory figures below are approximate and refer to common 4-bit quantised builds. Actual memory depends on context length and runtime. Check the model card before downloading.

| Model | Parameters | Download (Q4, approx.) | RAM / VRAM | Good fit |
| --- | --- | --- | --- | --- |
| `llama3.2:3b` | 3B | ~2.0 GB | 4–6 GB | Default; CPU-friendly, fast enough for a 25 s budget |
| `phi3.5:3.8b` | 3.8B | ~2.2 GB | 6 GB | Small, decent instruction following |
| `qwen2.5-coder:7b` | 7.6B | ~4.7 GB | 8–10 GB | Best code understanding per gigabyte |
| `llama3.1:8b` | 8B | ~4.9 GB | 8–10 GB | Strong general explanations |
| `deepseek-coder-v2:16b` | 16B (MoE, 2.4B active) | ~9 GB | 16 GB | Code-focused, needs a capable machine |
| `qwen2.5-coder:14b` | 14.7B | ~9 GB | 16 GB+ | Higher quality, slower on CPU |

**If your machine is modest:** start with `llama3.2:3b` or `qwen2.5-coder:7b` on a GPU with 8 GB VRAM. A 7B model running on CPU only can take longer than the 25-second request timeout, in which case CodeLens falls back to the deterministic answer — still useful, just less conversational.

### Enabling Ollama

```bash
# 1. Install Ollama, then pull a model
ollama pull llama3.2:3b

# 2. Make sure the server is running (usually automatic)
ollama serve
```

Create `.env.local` in the project root:

```dotenv
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b
```

Restart `npm run dev`. The explainer header changes from `AST fallback` to the model name when a live model answers. Nothing leaves your machine with this setup.

### Using a hosted or OpenAI-compatible endpoint

```dotenv
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

If both providers are configured and neither is pinned, the OpenAI-compatible one wins. Provider calls always run server-side (Next.js) or in Rust (desktop). A key saved through the web Settings dialog lives in that browser's localStorage and is forwarded with the explain request to the local Next.js server — it is never bundled into the app.

### Desktop app configuration

The packaged app reads configuration on every request. There are two ways to configure it.

**In the app (recommended).** Open the AI panel and click the gear icon next to the reset button. Pick **Ollama** or **API**, enter the base URL, press **load from endpoint** to choose from the models that endpoint actually serves (or type a name), set a **Thinking** level, add the API key for hosted providers, then **Save**. The model and thinking selectors under the AI panel header then switch either value without reopening the dialog.

On the desktop build this writes `%USERPROFILE%\.codelens\config.json` and takes effect on the next question. The dialog shows the effective model, the file path it saves to, and warns when an environment variable is overriding the file. In the web build the same dialog writes to this browser's localStorage; the saved provider, model, key and thinking level are attached to each `/api/explain` request, overriding the server's `.env.local` for that request.

**By file or environment.** Settings are resolved in this order, and a higher-priority source wins:

1. **Real environment variables** — useful for launching from a terminal or CI.
2. **A `.env` file next to `CodeLens AI.exe`** — no rebuild required.
3. **`%USERPROFILE%\.codelens\config.json`** (or `~/.codelens/config.json`) — what the Settings dialog writes.

The same key names are used everywhere:

```dotenv
# .env next to CodeLens AI.exe
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# or, for a local model
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2:3b
```

```json
{
  "CODELENS_PROVIDER": "ollama",
  "OLLAMA_BASE_URL": "http://localhost:11434",
  "OLLAMA_MODEL": "qwen2.5-coder:7b",
  "CODELENS_THINKING": "off"
}
```

`CODELENS_PROVIDER` is optional. Set it to `ollama` or `openai-compatible` to pin the provider; without it, a saved API key wins over Ollama. Save the second example as `%USERPROFILE%\.codelens\config.json`. Restart the app after changing the file directly — the Settings dialog needs no restart. Nothing in `.env`, `.env.local`, or the user config is bundled into the `.exe`; only `NEXT_PUBLIC_*` variables can ever reach a Next.js client bundle, and this project uses none.

### What gets sent to the model

Only the active file and its immediate context: the file path, source code, exported and internal symbols, resolved imports, and one-hop neighbours. Uploaded project contents are not sent wholesale, and the prompt is capped at 60,000 characters of code. This keeps requests small, cheap, and focused.

### When the model is not used

The deterministic explainer runs in three cases: no provider is configured, the provider returns a non-OK response, or the call exceeds 25 seconds. It produces structured answers — summary, public surface, dependency context, cycles, and likely review hotspots — with real citations. That is why the demo works out of the box with no key and no GPU. In the desktop app, an unconfigured provider simply produces the same AST answer; the UI stays usable.

---

## Hardware requirements

### Running the app

| | Minimum | Comfortable |
| --- | --- | --- |
| OS | Windows 10, macOS 12, or Linux | Any current OS |
| CPU | 2 cores | 4 cores |
| RAM | 4 GB | 8 GB |
| Disk | ~500 MB for `node_modules` and build | 1 GB free |
| GPU | Not required | Not required |
| Runtime | Node.js 18.17+ | Node.js 20 or 22 LTS |
| Browser | Chrome, Edge, Firefox, or Safari (current) | — |

This is a normal Next.js app. The production page is prerendered and ships about **251 kB of first-load JavaScript**. Indexing is CPU-bound TypeScript parsing; a few hundred small files finish in milliseconds to a couple of seconds.

**Is it hard to run?** No. The application itself runs on an ordinary laptop with 4 GB of RAM. If you skip the LLM — which is fully supported — you need no GPU, no key, and no internet after `npm install`.

### Running the packaged Windows app

| | Requirement |
| --- | --- |
| OS | Windows 10 or 11, 64-bit |
| Runtime | WebView2 (already present on current Windows) |
| Node.js | Not required |
| GPU | Not required |
| Download | The `.exe` plus WebView2 assets; the NSIS installer is the smaller choice |

Building the desktop app locally is the only heavy step: install Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK, use the MSVC Rust toolchain (`rustup default stable-x86_64-pc-windows-msvc`), and budget a few GB for the Rust `target` cache plus several minutes for the first compile. GitHub Actions handles this on a clean `windows-latest` runner.

### Running a local model (optional)

| Setup | What to expect |
| --- | --- |
| 8 GB RAM, CPU only | 3B models work; responses arrive in seconds to tens of seconds |
| 16 GB RAM, CPU only | 7–8B models work but may exceed the 25 s timeout; 3B is smoother |
| 8 GB VRAM GPU | 7B models are comfortable and fast |
| 12–16 GB VRAM GPU | 8B–14B models are comfortable |
| Apple Silicon, 16 GB unified memory | 7–8B models run well through Ollama |

Two practical limits matter more than raw specs:

- **The 25-second timeout.** Slow CPU inference will fall back to the AST answer rather than hang the UI.
- **The 400-file indexing cap.** The graph stays readable, and the browser does not have to render thousands of nodes. For very large monorepos, upload the package you care about rather than the whole workspace.

---

## Project structure

```
codelens/
├─ .github/workflows/         Windows release automation
├─ docs/screenshots/          README images (5 PNGs)
├─ scripts/                   Desktop static-export build helper
├─ src/
│  ├─ app/                    Next.js App Router entry points and API routes
│  ├─ components/
│  │  ├─ ui/                  Small shadcn-style primitives
│  │  └─ workspace/           The entire application UI
│  └─ lib/                    Analysis, graph, ZIP, AI, and sample logic
├─ src-tauri/                 Tauri v2 desktop shell (Rust + config + icons)
├─ .env.example               Documented optional LLM variables
├─ components.json            shadcn/ui metadata
├─ next.config.mjs
├─ package.json
├─ postcss.config.mjs
├─ tailwind.config.ts
└─ tsconfig.json
```

### Application files

| File | What it is responsible for |
| --- | --- |
| `src/app/layout.tsx` | Root layout. Loads Inter and JetBrains Mono through `next/font`, sets metadata and theme colour, imports React Flow's stylesheet and `globals.css`. |
| `src/app/page.tsx` | The home route. Renders `<Workspace />`; no data fetching, so the shell is statically prerendered. |
| `src/app/globals.css` | Design tokens (`canvas`, `panel`, `edge`, `ink`, `accent`, emerald, amber), base styles, custom scrollbars, React Flow dark overrides, and keyframe animations (pulse, scan, fade). |
| `src/app/api/analyze/route.ts` | Server-side analysis endpoint for archives up to 400 files / 8 MB. Validates paths and sizes, runs the TypeScript Compiler API analyzer, and falls back to the browser parser on failure. Larger uploads never reach it; the client parses them directly. |
| `src/app/api/explain/route.ts` | AI endpoint. Sanitises the file context, accepts optional browser-saved provider/model/thinking overrides, calls Ollama or an OpenAI-compatible endpoint with a 25-second timeout, and returns a deterministic AST answer if anything fails. |
| `src/app/api/models/route.ts` | Model-list proxy for the web build. Queries Ollama `/api/tags` or any OpenAI-compatible `/models` so the browser can populate the model selector without CORS issues. |

### UI primitives

| File | What it is responsible for |
| --- | --- |
| `src/components/ui/button.tsx` | `class-variance-authority` button with `default`, `solid`, `secondary`, `outline`, `ghost`, and `danger` variants plus icon sizes. |
| `src/components/ui/badge.tsx` | Small status pill with accent, emerald, amber, and muted variants, used for parser type, cycles, and graph health. |
| `src/components/ui/input.tsx` | Styled text input matching the IDE theme. |
| `src/components/ui/kbd.tsx` | Renders a keyboard key chip (`⌘K`, `Esc`, `Shift-Enter`). |

### Workspace components

| File | What it is responsible for |
| --- | --- |
| `src/components/workspace/Workspace.tsx` | The orchestrator. Holds project, active file, view mode, layout, panel state, search, highlight, upload progress, drag-and-drop, and errors. Runs the GSAP boot timeline, keyboard shortcuts, ZIP handling, and project switching. |
| `src/components/workspace/CommandHeader.tsx` | Top bar: project switcher, cycle/health badge, live metrics (files, symbols, edges, time, parser), Split/Graph/Inspector switch, Load .zip, Close build for imported archives, search, and panel toggles. |
| `src/components/workspace/FileExplorer.tsx` | Filterable file tree grouped by directory, with a count and file-type hint. |
| `src/components/workspace/SymbolOutline.tsx` | Context panel for the active file: LOC, imports, exported and internal symbols, and every resolved import with its line. |
| `src/components/workspace/DependencyGraph.tsx` | React Flow canvas with a custom file node, hierarchical/radial controls, legend, fit-view, GSAP node and edge animations, selection dimming, and double-click to open a file. |
| `src/components/workspace/CodeViewer.tsx` | Source view with line numbers, a custom tokenizer for TS/JS, clickable import specifiers, symbol badges on definitions, active-line highlighting, scroll-to-line, and a pulse effect when jumping from a citation. |
| `src/components/workspace/AiExplainerPanel.tsx` | The assistant. Shows attached context, quick actions (explain, trace, bugs, exports), the model and thinking selectors, chat history, provider badge, pending state, and error handling. Calls `/api/explain` on the web or the Rust bridge on desktop, and links citations back to the code. The gear button opens model settings in both builds. |
| `src/components/workspace/AiMarkdown.tsx` | Minimal, safe markdown renderer for answers: headings, lists, code spans, tables, bold text, and `[path:line]` citations that become clickable buttons. |
| `src/components/workspace/SymbolSearchModal.tsx` | `⌘K` command palette. Searches symbols, usages, and files with arrow-key navigation and Enter/Escape handling. |
| `src/components/workspace/IngestionOverlay.tsx` | Full-screen five-stage indexing overlay with a GSAP progress bar, stage checklist, and the file name being processed. |
| `src/components/workspace/StartupBuildPrompt.tsx` | Launch dialog that asks for a `.zip` or lets the user explore the bundled CodeLens engine already on screen. Skipped when a previous build is restored. |

### Analysis and data layer

| File | What it is responsible for |
| --- | --- |
| `src/lib/types.ts` | The shared contract: `Project`, `FileAnalysis`, `SymbolInfo`, `ImportRecord`, `DependencyEdge`, `UsageRecord`, `AnalysisMetrics`, `ViewMode`, explain request/response, and chat message types. |
| `src/lib/analyzer.ts` | Server parser built on the TypeScript Compiler API. Extracts symbols with signatures and line ranges, imports (including type-only), exports, and usage references. |
| `src/lib/analyzerCore.ts` | Parser-independent core: path normalisation, relative import resolution (extensions and `/index`), external keys, edge construction, Tarjan SCC cycle detection, usage matching, and metrics. |
| `src/lib/clientAnalyzer.ts` | Browser fallback parser using regex/heuristics. Produces the same `AnalysisResult` shape when the API route is unavailable or the compiler fails; this is the parser used by the static desktop build. |
| `src/lib/desktopExplainer.ts` | Detects the Tauri webview and invokes the `explain_desktop` Rust command with the same grounding prompt used by the web API. Keeps desktop LLM calls and keys out of the page. |
| `src/lib/llmSettingsStore.ts` | The shared settings surface: Rust config commands on desktop, localStorage plus per-request `/api/explain` overrides on the web, and model-list loading through either `/api/models` or Rust. |
| `src/lib/desktopSettings.ts` | Typed bridge to the `get_llm_settings`, `save_llm_settings` and `list_models` commands. The API key never comes back through it — only a `has_api_key` flag. |
| `src/components/workspace/LlmSettingsDialog.tsx` | In-app model settings: Ollama or any OpenAI-compatible endpoint (with presets for OpenAI, OpenRouter, Groq, LM Studio and vLLM), a model field plus a live "load from endpoint" model selector, a Thinking level selector, key handling, validation, save confirmation, and an environment-override warning. |
| `src/lib/graphLayout.ts` | Converts analysis into React Flow nodes and edges. Builds layered hierarchical or radial coordinates, external package nodes, edge kinds/styles, and the connected-path set used for dimming. |
| `src/lib/zipLoader.ts` | All upload safety: extension check, traversal and absolute-path rejection, ignored folders (`node_modules`, `.git`, `dist`, `.next`, etc.), binary detection, 2000-file and 512 KB-per-file guards, common-root stripping, and the sample-to-ZIP helper. No archive or decompressed size cap. |
| `src/lib/projectStore.ts` | IndexedDB persistence for the imported build. Loaded on startup, rewritten after each import, and cleared only by **Close build**. |
| `src/lib/projectPipeline.ts` | Turns file lists into `Project` objects. Caches sample repos, uploads to `/api/analyze` with a client fallback, creates uploaded projects, and picks a sensible entry file. |
| `src/lib/deterministicExplainer.ts` | The no-LLM explainer. Builds grounded answers for explain, trace, bugs, exports, and custom questions, plus the shared LLM prompt and citation helper. |
| `src/lib/utils.ts` | Small shared helpers: `cn` class merging, language detection, base/dir names, byte and millisecond formatting, pluralisation, clamping, truncation, and IDs. |

### Sample repositories

| File | What it is responsible for |
| --- | --- |
| `src/lib/samples/index.ts` | Registry of the two demo repositories and lookup by id. |
| `src/lib/samples/codelensCore.ts` | `codelens-core-engine`: 14 files of realistic compiler-engine code, including a deliberate `engine.ts ↔ registry.ts` circular dependency. |
| `src/lib/samples/nexusCommerce.ts` | `nexus-commerce-api`: a second, larger sample with an HTTP server, routers, products, cart, orders, pricing, and cache behaviour. |

### Root configuration

| File | What it is responsible for |
| --- | --- |
| `package.json` | Dependencies (Next 14, React 18, React Flow, GSAP, JSZip, Tauri API, lucide, cva) and scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `build:desktop`, `desktop:dev`, `build:exe`. |
| `package-lock.json` | Locked dependency tree for reproducible installs. |
| `next.config.mjs` | Enables React strict mode and keeps the TypeScript compiler external to the server bundle. When `CODELENS_DESKTOP=1`, switches to `output: "export"` with unoptimized images for Tauri. |
| `tsconfig.json` | Strict TypeScript, bundler resolution, `@/*` path alias to `src/*`. |
| `tsconfig.tsbuildinfo` | Incremental typecheck cache generated by `tsc`; not source. |
| `tailwind.config.ts` | Content globs, custom colour tokens, font variables, shadows, and animations used across the workspace. |
| `postcss.config.mjs` | Tailwind and Autoprefixer pipeline. |
| `.eslintrc.json` | Extends `next/core-web-vitals`. |
| `components.json` | shadcn/ui metadata (style, aliases, icon library) for adding components later. |
| `.env.example` | Documents both LLM setups; copy to `.env.local` only if you want one. |
| `.gitignore` | Excludes `node_modules`, `.next`, build output, TypeScript caches, and `.env`/`.env.local` files. |
| `next-env.d.ts` | Next.js ambient type references, generated on install/build. |
| `docs/screenshots/*.png` | The five UI screenshots used in this README. |
| `scripts/build-desktop.mjs` | Runs the Next.js build with `CODELENS_DESKTOP=1`, producing the static `out/` directory consumed by Tauri. |
| `scripts/collect-artifacts.mjs` | Copies the Tauri executable and NSIS installer to `dist/codelens-ai.exe` and `dist/codelens-ai-setup.exe`. |
| `.github/workflows/release.yml` | Builds the Windows app and installer on `windows-latest`, uploads workflow artifacts, and publishes a GitHub Release for `v*` tags. |

### Desktop shell

| File | What it is responsible for |
| --- | --- |
| `src-tauri/tauri.conf.json` | Tauri v2 app config: Next dev URL, static `out/` frontend, window size, NSIS target, icons, and installer options. |
| `src-tauri/Cargo.toml` | Rust crate `codelens-ai` with Tauri 2, serde, serde_json, and ureq (HTTP client). |
| `src-tauri/Cargo.lock` | Pinned Rust dependency graph for reproducible builds. |
| `src-tauri/build.rs` | Standard Tauri build script. |
| `src-tauri/src/main.rs` | Windows entry point; hides the console in release builds. |
| `src-tauri/src/lib.rs` | Tauri setup and three commands: `explain_desktop` calls the model, `get_llm_settings` reports the resolved provider, and `save_llm_settings` writes `~/.codelens/config.json`. Reads provider config from env, sibling `.env`, or the config file, then calls Ollama or an OpenAI-compatible endpoint. |
| `src-tauri/capabilities/default.json` | Tauri capability for the `main` window (core permissions only). |
| `src-tauri/icons/*` | Generated Windows/macOS icon set used by the bundle and installer. |
| `src-tauri/app-icon.jpg` | 1024px source artwork for regenerating icons with `npx tauri icon`. |

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl K` | Open symbol search |
| `↑` / `↓` | Move through search results |
| `Enter` | Open the selected result |
| `Enter` | Send a message in the AI panel |
| `Shift Enter` | New line in the AI input |
| `Esc` | Close search or the active overlay |

Graph interactions: scroll to zoom, drag the background to pan, click a node to focus it and its neighbours, double-click to open the file. The controls at the bottom-left zoom, fit, and reset the view.

---

## Safety and limits

| Guard | Limit |
| --- | --- |
| Archive size | No cap |
| Decompressed size | No cap |
| Indexed files | 2000 per project |
| Single file | 512 KB |
| Server analyzer request | 400 files / 8 MB (larger archives parse in the browser) |
| Indexed extensions | `.ts`, `.tsx`, `.js`, `.jsx` |
| Ignored directories | `node_modules`, `.git`, `dist`, `build`, `.next`, `coverage`, `.turbo`, `.cache`, `vendor` |
| Ignored files | Minified bundles, source maps, `.d.ts`, lockfiles |
| Path safety | Rejects `..`, absolute paths, Windows drive paths, NUL bytes, and double slashes |
| Model context | 60,000 characters of code, 25-second timeout |

Uploads are processed in memory and never leave the machine, but the active imported build is persisted in the app's local IndexedDB so it survives an app restart. Press **Close build** in the header to delete it; closing the window never does. With Ollama, model requests stay on your machine. With a hosted provider, only the active file context is sent. The desktop binary embeds no API keys or `.env` files; provider settings are read at runtime.

---

## Desktop packaging and releases

The Windows build is a Tauri v2 shell around a static Next.js export:

1. `npm run build:desktop` sets `CODELENS_DESKTOP=1`, builds the app with `output: "export"`, and writes `out/`. Route handlers are not emitted, so the desktop bundle contains only static assets.
2. In the webview, detection of `__TAURI_INTERNALS__` routes analysis through the browser parser and AI requests through `invoke("explain_desktop")`.
3. The Rust command reads `OPENAI_*` / `OLLAMA_*` settings from the environment, a `.env` beside the executable, or `%USERPROFILE%\.codelens\config.json` (written by the in-app Settings dialog), then performs the HTTP request. Keys stay in the Rust process.

### Build locally on Windows

Prerequisites:

- Node.js 18.17+ and npm.
- Rust with the **MSVC** toolchain: `rustup default stable-x86_64-pc-windows-msvc`.
- Visual Studio Build Tools with **Desktop development with C++** and the Windows 10/11 SDK.
- WebView2 runtime (present on current Windows 10/11).

```bash
npm ci
npm run build:desktop   # verify the static export alone
npm run build:exe       # Tauri release build + NSIS installer
```

Artifacts:

- `dist/codelens-ai.exe`
- `dist/codelens-ai-setup.exe`

The collector copies from `src-tauri/target/release/` and normalizes the installer name, which can vary slightly by Tauri version. The installer is not code-signed, so Windows SmartScreen may warn on first launch.

### GitHub Actions release workflow

`.github/workflows/release.yml` runs on every `v*` tag and on manual dispatch, with `contents: write` permission:

1. Checks out the repo and installs Node 20 dependencies with `npm ci`.
2. Installs stable Rust and caches `src-tauri` builds.
3. Runs `npm run build:exe` on `windows-latest`.
4. Uploads both executables as workflow artifacts and, for tag pushes, publishes a GitHub Release with generated notes.

### Publishing a release

```bash
git add .
git commit -m "Add Windows desktop packaging and release workflow"
git push origin main

git tag v1.0.0
git push origin v1.0.0
```

Pushing the tag is what triggers the workflow. To retry a release, bump the version in `package.json` and `src-tauri/tauri.conf.json` (keep them in sync), or delete and re-push the tag:

```bash
git tag -d v1.0.0
git push origin :refs/tags/v1.0.0
git tag v1.0.0
git push origin v1.0.0
```

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server on port 3000 |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run ESLint (`next/core-web-vitals`) |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run build:desktop` | Build the static Tauri frontend into `out/` |
| `npm run desktop:dev` | Open the Tauri window against the Next.js dev server |
| `npm run build:exe` | Build the Windows release binary and NSIS installer, then copy both to `dist/` |

This repository is verified with `npx tsc --noEmit`, `npx next lint`, `npm run build`, and `npm run build:desktop`. The UI screenshots above were captured from the production web build. The Tauri Rust compile requires the MSVC Build Tools described above; the GitHub workflow builds it on `windows-latest`.

---

## Troubleshooting

**“Could not find a production build” or a missing vendor chunk**
Delete the build cache and rebuild. Mixing builds from different Next.js versions leaves stale chunks in `.next`.

```bash
rm -rf .next
npm run build
npm start
```

**The AI answers in a structured, technical tone**
That is the deterministic AST explainer. It means no provider answered. Check the model selected under the AI panel header (or in the gear settings), that the Ollama server is running, and that the model name matches `ollama list`. A 25-second timeout is the most common reason a local model falls back.

**A large repository is slow to index**
The cap is 2000 files and 512 KB per file, with no archive size cap. Upload a single package or the `src` directory rather than a monorepo root if the graph feels crowded.

**A ZIP is rejected**
It may contain only unsupported files or include unsafe paths. There is no size limit. The error message names the reason.

**Desktop build fails with `link.exe` or `dlltool` errors**
Rust is using the GNU toolchain or Git Bash's Unix `link`. Install Visual Studio Build Tools with the C++ workload and Windows SDK, then select MSVC: `rustup default stable-x86_64-pc-windows-msvc`. Reopen the terminal so the MSVC environment is picked up.

**Desktop AI returns the AST fallback**
The shell found no provider. Click the gear icon in the AI panel and save a model or API key, or put `OLLAMA_MODEL` / `OPENAI_API_KEY` in the environment, a `.env` next to the executable, or `%USERPROFILE%\.codelens\config.json`. The web app also falls back to `.env.local` when no in-app model is saved.

**Desktop uploads show `client AST`**
Expected: the static bundle has no server parser. The same symbols and graph are built with the browser fallback; for maximum parser fidelity on large archives, use the web build.

---

<div align="center">
<sub>Built with Next.js, the TypeScript Compiler API, React Flow, GSAP, and Tauri. The LLM is optional by design.</sub>
</div>
