# Comrade Agency

Comrade Agency — desktop chat app powered by the local Comrade Ship engine, with MCP connections and single-file code artifacts.

Russian interface, Microsoft Office reference, avatars and MCP OAuth: see [IMPLEMENTATION.md](docs/IMPLEMENTATION.md).

Install dependencies with `npm install`, then `npm test` for automated checks, `npm start` to run.
A desktop messenger for AI agents. Select a local GGUF model for Comrade Ship, hand
each agent a set of tools, and every reply that carries code becomes **one runnable
artifact** — a single file you can preview, copy or save.

Black and white, no telemetry. Model inference and conversation memory stay on your
machine. Optional web search and remote MCP connections make network requests only
when explicitly enabled and used.

![Comrade Agency](src/renderer/assets/logo.svg)

## Features

- **Comrade Ship** — runs local GGUF inference through a persistent Rust/llama.cpp
  process. Select a model, context size, GPU layers, response style and output limit;
  no cloud model API is used.
- **Expert review** — three local expert passes check evidence, clarity and reasoning;
  a separate local judge produces the final answer. Disable this in engine settings
  for faster single-pass replies.
- **Topic bank** — keeps a private, searchable index of topics from your messages.
  Only user-written excerpts are stored, relevant notes are retrieved in both reasoning
  modes, and the bank can be inspected or cleared in engine settings.
- **Agents** — name, avatar (built-in cat pack or your own upload), system prompt,
  temperature, a per-agent local GGUF model, and the tools it is allowed to use.
- **Obscura browser** — optionally let an agent open and read public websites in a
  local Obscura browser. Install Obscura separately, select its executable in
  Comrade Ship settings, and enable browser access per agent. Every click and field
  change requires a native confirmation; stealth mode, proxies and private-network
  navigation are not enabled.
- **Web search** — opt in per agent to let it search DuckDuckGo for current references.
  Search queries are sent to DuckDuckGo only when the agent calls the search tool.
- **Computer control** — opt in per agent to let it run terminal commands or change
  selected app preferences, and discover installed CLI-Anything app harnesses on PATH.
  The model can use a matching installed harness through the terminal; this does not
  install harnesses or provide a universal control interface for every app. Every
  command and each settings change requires a separate native confirmation; commands
  are time- and output-limited. App-setting changes are restricted to language, theme,
  reasoning visibility, automatic artifact opening and sidebar width.
- **Chats** — messenger layout: sidebar of chats on the left, conversation in the
  middle. Each chat keeps a local context summary updated after every completed turn;
  new model requests receive that summary plus the current turn, not the full transcript.
  Streamed replies, rotating "thinking" captions, visible reasoning blocks and
  tool runs. Set a local custom wallpaper with separate light/dark dimming, grain and
  blur filters. Attach UTF-8 text/code, PDF or DOCX files (up to 8 MB each, 10 per
  message); their extracted text is sent as reference context.
- **Reminders** — ask an agent to create a one-time reminder. Comrade Agency sends a
  desktop notification at the scheduled time and keeps working after the window closes;
  open the app or quit it from the system tray.
- **Projects** — group chats into project workspaces, choose an agent for each new
  project chat, and provide project instructions, context, an icon, a banner and
  reference files. Text/code, PDF and DOCX files are extracted locally (up to 8 MB
  each and 10 files per project) and included as reference context.
- **Connections (MCP)** — GitHub, Google Mail, Calendar, Drive, Notion, Linear, Slack
  and any custom server. Remote servers speak Streamable HTTP; local servers are
  launched over stdio. Agents can use tools in up to eight consecutive rounds,
  reasoning over each result before deciding whether another call is needed. Tools
  are namespaced per connection and resolved in the main process.
- **Artifacts** — fenced code becomes downloadable files; replies without code are saved
  as Markdown. HTML/CSS/JS blocks are merged into one runnable document, previewed in a
  sandboxed frame and switchable to a numbered source view. The artifact library keeps
  every version across chats and can reopen or download each one.
- **Model catalog** — lists private Comrade model repositories and opens an email inquiry
  for current quantized releases. It does not collect payments or deliver model files;
  adapters are not offered. An online checkout and secure delivery require a separately
  deployed backend and are intentionally not enabled in the desktop app.
- **Local storage** — everything lives in one JSON file inside the app's `userData`
  directory, written atomically with a rolling backup.

## Requirements

- Node.js 20+, npm, Rust 1.80+ and Cargo (to build and package the local engine)
- A local GGUF model file (not bundled with the app)
- macOS 11+ or Windows 10+

```bash
npm install
npm start          # run the app from source
```

First run shows the welcome screen:

1. **Choose a default GGUF model** — open **Comrade Ship** and select a local `.gguf`
   file. On Apple Silicon, GPU offload is enabled by default; lower GPU layers if the
   model does not fit in memory.
2. **Create an agent** — choose the default model or assign a different local GGUF.
   Use **Add GGUF…** in the agent editor to add another model to the picker.
3. **Connect tools** — `Connections` → *Browse catalog*, then *Sync tools* to pull the
   tool list from the server and tick the connections the agent may use.

## Testing

```bash
npm install
npm test          # unit tests: local engine bridge, topic bank, store, MCP, projects, reminders
python3 tests/check_assets.py   # renderer paths, reference schema, package deps
```

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Cmd/Ctrl + N` | New agent |
| `Cmd/Ctrl + Shift + N` | New chat |
| `Cmd/Ctrl + ,` | Settings |
| `Cmd/Ctrl + Shift + A` | Toggle the artifact panel |
| `Enter` | Send · `Shift + Enter` for a new line |

## Packaging

```bash
npm run icons      # logo.png -> build/icon.icns, build/icon.ico, PNG set
npm run dist:mac   # zip for arm64 and x64 -> dist/
npm run dist:win   # run on Windows: nsis installer + portable x64 -> dist/
```

The build compiles Comrade Ship for each packaged architecture and ships its native
sidecar next to the app. macOS packages are unsigned ZIPs; the first launch may require
opening the app from Finder. Cross-architecture macOS builds require both Rust targets
(`aarch64-apple-darwin` and `x86_64-apple-darwin`). GGUF weights are not bundled;
choose a model after launch. Fonts are bundled locally.

## Layout

```
src/main/            Electron main process
  main.js            window, menu, IPC surface
  preload.js         context-isolated bridge (window.comrade)
  services/store.js  JSON store with atomic writes + normalize
  services/comrade-ship.js local summaries, expert/judge orchestration and memory retrieval
  services/local-engine.js persistent Rust sidecar and streaming protocol
  services/obscura.js    local Obscura CDP lifecycle and browser operations
  services/topic-bank.js local topic extraction and retrieval
  services/ai.js     MCP server listing and legacy provider helpers
  services/project-files.js local text, PDF and DOCX extraction
  services/mcp.js    MCP tool namespacing / schema flattening
  services/stdio.js  short-lived stdio MCP bridge
  services/remote-mcp.js   Streamable HTTP MCP + OAuth (PKCE via SDK)
  services/credentials.js  OAuth tokens in Electron safeStorage
  services/avatar.js image crop → 256×256 PNG data URL
  services/knowledge.js  local Microsoft Office reference search
src/reference/       microsoft.json — curated Office how-to articles
src/renderer/        UI (no bundler: plain scripts sharing window.* modules)
  index.html         shell + CSP
  css/               fonts.css, app.css, extensions.css
  js/                util, store, thoughts, artifacts, mcp-client, chat,
                     views, views-pages, views-editors, i18n, integrations, app
  assets/avatars/    cat1–cat8.jpg (preset avatars)
assets/fonts/        LINE Seed JP + Climate Crisis (bundled offline)
build/               generated application icons
scripts/             icon generators, preview_server.py
tests/               node --test unit tests + check_assets.py
```

## Notes

- Chat inference uses the agent's selected local GGUF model, or the configured
  default; the renderer never supplies a model endpoint or API key.
- Remote MCP traffic runs in the main process too, so the renderer keeps a strict
  `connect-src 'self'` policy.
- Computer-control permission is off by default and checked in the main process.
  Terminal commands and app-setting changes are shown to the user and require
  one-time approval; no approval is remembered.
- Local stdio servers are started per request, asked a short JSON-RPC sequence and
  stopped again (20 s budget) — no long-lived daemons.

## License

MIT. Bundled fonts keep their own licences (see `assets/fonts/`).
