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

Open [http://localhost:3000](http://localhost:3000). The `codelens-core-engine` sample repo is loaded on first paint.

To load your own code, click **Load .zip** or drag an archive anywhere onto the window. You do not need to configure an LLM — the app works end to end without one.

Production build:

```bash
npm run build
npm start
```

> If you previously ran a build with another Next.js version and see a missing vendor chunk, delete `.next` and rebuild. This project pins Next 14.2.35.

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

**1. Ingest.** A ZIP is opened in the browser with JSZip. Before a single file is extracted, entries are checked for traversal (`../`), absolute paths, drive letters, and NUL bytes. Generated folders and lockfiles are skipped. The archive is capped at 25 MB compressed, 25 MB decompressed, 400 indexed files, and 512 KB per file. A declared-size check rejects zip bombs before materialising large entries. Only `.js`, `.jsx`, `.ts`, and `.tsx` are indexed.

**2. Parse.** Uploaded projects are sent to `/api/analyze`, where the TypeScript Compiler API walks each AST and records functions, classes, interfaces, types, enums, methods, and arrow functions with exact line ranges and signatures. If the API route is unavailable or the compiler throws on exotic syntax, a browser-side regex parser keeps the workspace functional instead of failing.

**3. Resolve.** A shared resolver (`analyzerCore.ts`) maps relative imports to real files, handling extensions and `/index` files. Unresolved imports become synthetic `external:package` nodes. Cycles are found with Tarjan's strongly connected components algorithm, so an entire circular group is marked, not just one edge.

**4. Visualise.** `graphLayout.ts` turns the analysis into React Flow nodes in a layered left-to-right hierarchy or a radial ring. GSAP handles the entrance choreography and the edge-drawing animation. The header shows real parse metrics: files, symbols, edges, cycles, parser, and elapsed milliseconds.

**5. Explain.** `/api/explain` receives the active file's code (up to 60,000 characters), its symbols, imports, and neighbour graph. If an LLM is configured it is called with a grounding prompt; if not — or if it errors, times out, or returns nothing — a deterministic AST answer is produced from the same context. The UI never shows a dead end.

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
| **OpenAI-compatible** | When `OPENAI_API_KEY` is set (takes priority over Ollama) | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Depends on the endpoint |

Any server that implements `POST /chat/completions` works, including OpenAI, OpenRouter, Groq, LM Studio, vLLM, and llama.cpp's server. The request uses `temperature: 0.2`, a 25-second timeout, and a system prompt that instructs the model to answer only from the supplied context and cite `[filePath:line]`.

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

If both providers are configured, the OpenAI-compatible one wins. Requests are server-side only; the key is never exposed to the browser.

### What gets sent to the model

Only the active file and its immediate context: the file path, source code, exported and internal symbols, resolved imports, and one-hop neighbours. Uploaded project contents are not sent wholesale, and the prompt is capped at 60,000 characters of code. This keeps requests small, cheap, and focused.

### When the model is not used

The deterministic explainer runs in three cases: no provider is configured, the provider returns a non-OK response, or the call exceeds 25 seconds. It produces structured answers — summary, public surface, dependency context, cycles, and likely review hotspots — with real citations. That is why the demo works out of the box with no key and no GPU.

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
├─ docs/screenshots/          README images (5 PNGs)
├─ src/
│  ├─ app/                    Next.js App Router entry points and API routes
│  ├─ components/
│  │  ├─ ui/                  Small shadcn-style primitives
│  │  └─ workspace/           The entire application UI
│  └─ lib/                    Analysis, graph, ZIP, AI, and sample logic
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
| `src/app/api/analyze/route.ts` | Server-side analysis endpoint. Validates paths and sizes (400 files, 25 MB total, 512 KB per file, 30 MB request), runs the TypeScript Compiler API analyzer, and falls back to the browser parser on failure. |
| `src/app/api/explain/route.ts` | AI endpoint. Sanitises the file context, resolves the configured provider, calls Ollama or an OpenAI-compatible endpoint with a 25-second timeout, and returns a deterministic AST answer if anything fails. |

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
| `src/components/workspace/CommandHeader.tsx` | Top bar: project switcher, cycle/health badge, live metrics (files, symbols, edges, time, parser), Split/Graph/Inspector switch, Load .zip, search, and panel toggles. |
| `src/components/workspace/FileExplorer.tsx` | Filterable file tree grouped by directory, with a count and file-type hint. |
| `src/components/workspace/SymbolOutline.tsx` | Context panel for the active file: LOC, imports, exported and internal symbols, and every resolved import with its line. |
| `src/components/workspace/DependencyGraph.tsx` | React Flow canvas with a custom file node, hierarchical/radial controls, legend, fit-view, GSAP node and edge animations, selection dimming, and double-click to open a file. |
| `src/components/workspace/CodeViewer.tsx` | Source view with line numbers, a custom tokenizer for TS/JS, clickable import specifiers, symbol badges on definitions, active-line highlighting, scroll-to-line, and a pulse effect when jumping from a citation. |
| `src/components/workspace/AiExplainerPanel.tsx` | The assistant. Shows attached context, quick actions (explain, trace, bugs, exports), chat history, provider badge, pending state, and error handling. Calls `/api/explain` and links citations back to the code. |
| `src/components/workspace/AiMarkdown.tsx` | Minimal, safe markdown renderer for answers: headings, lists, code spans, tables, bold text, and `[path:line]` citations that become clickable buttons. |
| `src/components/workspace/SymbolSearchModal.tsx` | `⌘K` command palette. Searches symbols, usages, and files with arrow-key navigation and Enter/Escape handling. |
| `src/components/workspace/IngestionOverlay.tsx` | Full-screen five-stage indexing overlay with a GSAP progress bar, stage checklist, and the file name being processed. |

### Analysis and data layer

| File | What it is responsible for |
| --- | --- |
| `src/lib/types.ts` | The shared contract: `Project`, `FileAnalysis`, `SymbolInfo`, `ImportRecord`, `DependencyEdge`, `UsageRecord`, `AnalysisMetrics`, `ViewMode`, explain request/response, and chat message types. |
| `src/lib/analyzer.ts` | Server parser built on the TypeScript Compiler API. Extracts symbols with signatures and line ranges, imports (including type-only), exports, and usage references. |
| `src/lib/analyzerCore.ts` | Parser-independent core: path normalisation, relative import resolution (extensions and `/index`), external keys, edge construction, Tarjan SCC cycle detection, usage matching, and metrics. |
| `src/lib/clientAnalyzer.ts` | Browser fallback parser using regex/heuristics. Produces the same `AnalysisResult` shape when the API route is unavailable or the compiler fails. |
| `src/lib/graphLayout.ts` | Converts analysis into React Flow nodes and edges. Builds layered hierarchical or radial coordinates, external package nodes, edge kinds/styles, and the connected-path set used for dimming. |
| `src/lib/zipLoader.ts` | All upload safety: extension check, 25 MB archive cap, traversal and absolute-path rejection, ignored folders (`node_modules`, `.git`, `dist`, `.next`, etc.), binary detection, per-file and decompressed caps, common-root stripping, and the sample-to-ZIP helper. |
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
| `package.json` | Dependencies (Next 14, React 18, React Flow, GSAP, JSZip, lucide, cva) and scripts: `dev`, `build`, `start`, `lint`, `typecheck`. |
| `package-lock.json` | Locked dependency tree for reproducible installs. |
| `next.config.mjs` | Enables React strict mode and keeps the TypeScript compiler external to the server bundle. |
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
| Archive size | 25 MB compressed |
| Decompressed size | 25 MB total |
| Indexed files | 400 per project |
| Single file | 512 KB |
| Request body | 30 MB (API) |
| Indexed extensions | `.ts`, `.tsx`, `.js`, `.jsx` |
| Ignored directories | `node_modules`, `.git`, `dist`, `build`, `.next`, `coverage`, `.turbo`, `.cache`, `vendor` |
| Ignored files | Minified bundles, source maps, `.d.ts`, lockfiles |
| Path safety | Rejects `..`, absolute paths, Windows drive paths, NUL bytes, and double slashes |
| Model context | 60,000 characters of code, 25-second timeout |

Uploads are processed in memory and never persisted. With Ollama, model requests stay on your machine. With a hosted provider, only the active file context is sent.

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server on port 3000 |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run ESLint (`next/core-web-vitals`) |
| `npm run typecheck` | Run `tsc --noEmit` |

This repository is verified with `npx tsc --noEmit`, `npx next lint`, and `npm run build`. The UI screenshots above were captured from the production build.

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
That is the deterministic AST explainer. It means no provider answered. Check that `.env.local` exists, the Ollama server is running, and the model name matches `ollama list`. A 25-second timeout is the most common reason a local model falls back.

**A large repository is slow to index**
The cap is 400 files. Upload a single package or the `src` directory rather than a monorepo root.

**A ZIP is rejected**
It may contain only unsupported files, exceed the size limits, or include unsafe paths. The error message names the reason.

---

<div align="center">
<sub>Built with Next.js, the TypeScript Compiler API, React Flow, and GSAP. The LLM is optional by design.</sub>
</div>
