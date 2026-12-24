# TheInformantGUI

GUI for ../TheInformant (Python CLI; see its CLAUDE.md for the data, schema and ground rules).
The user plans a central hub hosting all their program GUIs. This app must work both standalone
(pywebview window) and as a hub module. Chosen design (2026-11-22): pywebview + React + FastAPI;
hub loads React module packages, with an iframe fallback; backends are language-agnostic (most
Python, some C#) via the manifest `backend.kind`.

## Layout
- `src/informant_gui/`
  - `hub/contract.py`: hub backend contract (HubGuard, SecurityHeaders, ports, origins). Generic,
    no informant imports: it moves into a shared hub-kit package.
  - `api/app.py` (`create_app`: services + routers + middleware), `api/models.py` (strict request
    models), `api/deps.py` (Services on `app.state`), `api/errors.py`, `api/serve.py`
    (`informant-api`), `api/routes/{system,companies,graph,jobs}.py`,
    `api/services/{profiles,graph,llm,jobs,issues,geo}.py`.
  - `desktop/cli.py` (`informant-gui`), `desktop/instance.py` (up/down/status, state file),
    `desktop/window.py` (run: API + pywebview), `desktop/__main__.py`.
  - `config.py`: where TheInformant and the built UI are; `app_data_dir()` / `cache_dir()`.
- `ui/src/`: `app/` (App, main = standalone entry, module = hub export), `api/` (client, types),
  `features/{companies,network,lookup,recheck}/` (company tabs in `features/companies/tabs/`,
  shared blocks in `features/companies/parts.tsx`), `lib/` (encoding, safe-url, `charts/`), `styles/`
  (base, profile, readability, charts, front, standalone), `theme/` (theme package), `types/`.
- Tests: `tests/conftest.py` (fixtures, TOKEN), `test_api.py`, `test_issues.py`, `test_security.py`,
  `test_stage2.py` (history/changes, geocoding).

## Security (keep these properties)
- Token always required (HubGuard refuses tokens < 16 chars), header `X-Hub-Token` only: never
  accepted in a URL. The progress stream is read with fetch() (not EventSource) for this reason.
  `informant-api` without HUB_TOKEN generates one and prints a `#token=` link.
- CORS only for explicit origins (HUB_ORIGIN, `--dev` adds http://localhost:5173); none = same
  origin only. Host must be loopback. `SecurityHeaders`: CSP (self only; inline style attributes
  allowed), nosniff, no-referrer, COOP, frame-ancestors = self + allowed origins, `no-store` on /api.
  API docs only with `--dev`.
- Every request body is a strict pydantic model (`extra="forbid"`, bounded values, http(s)-only
  website, model names `^[A-Za-z0-9._:/-]{1,100}$`); path params validated (company number,
  job id). Job queue capped (MAX_PENDING 20 -> 429), history capped (100).
- Files only via the index by company number, resolved inside the output folder
  (`Profiles.path`). Explorer is launched with an argument list, never a shell.
- UI: every scraped link goes through `safeUrl()` (http/https/mailto only) in `Ext`; `main.tsx`
  accepts only a loopback `#api=` and a well-formed `#token=`, then clears the fragment. Theme
  packages from storage/import pass `sanitizePackage()` before reaching CSS variables.
- Desktop: stable port 47615 (`INFORMANT_GUI_PORT`; falls back to a free port) so localStorage
  persists; pywebview `private_mode=False` with storage in %LOCALAPPDATA%\TheInformantGUI\webview;
  external links open in the system browser. The state file (with the token) lives in the user's
  profile folder (chmod 600 on POSIX).

## Rules
- Never put GUI code in TheInformant. Import its library (`informant.pipeline`, `storage`, `graph`)
  via the uv path dependency; don't shell out to the CLI.
- The API runs with TheInformant's folder as cwd (`serve.build`): its .env, output/, cache and
  .informant_data/ are relative paths there.
- UI styles stay scoped under `.inf` and use `--inf-*` variables. No global CSS, no router that
  touches the URL (the hub owns it). The same colour means the same thing everywhere (lib/encoding.ts).
- Theme package = `ui/src/theme/` (no app imports; moves to hub-kit): ThemePackage (9 colours,
  8-colour categorical palette, fonts ui/reading/heading, radius, density), built-in presets,
  `ThemeProvider` (settings in localStorage `hub.theme.v1`, follow-system dark), `themeVars()` ->
  `--hub-*` on the `.inf` root (+ `data-mode`), `ThemeSettingsPanel` (pickers, contrast + OKLab
  similarity checks, import/export JSON). styles/base.css maps `--inf-*` from `--hub-*`
  (fallbacks = Informant Light). Inside Orpheus (formerly MyHub; C:\Code\Orpheus, WebView2 module page) the hub's theme
  wins: `theme/host.ts` reads MyHub's injected `window.__hubTheme` / `hubtheme` event (its own
  `--hub-bg/surface/text/subtext/line/accent/radius/font` names), validates it into a package
  (status colours + palette from the Informant preset of the same mode); `useTheme().hosted`.
  Never hard-code colours: use tokens or palette slots
  `--inf-p0..p7` (presets.SLOT: overview 0, people 1, timeline 2, records 3, market 4,
  financials 5, insights 6). New palettes must pass the dataviz validate_palette.js.
- styles/front.css (loaded last) = the look shared with Orpheus's dashboard: navigation along the top, one accent, one
  focal card (`--inf-focal`, Orpheus's third accent; used nowhere else). Fallbacks keep the app's own themes working.
  Inside Orpheus the fonts are the hub's (`themeVars(theme, hosted)`).
- Company overview opens with `features/companies/Front.tsx`: headline (words worked out in `headline.ts` from figures and
  risk flags, no LLM), Worth checking, four figures, How it got here, More. Every tab stays in the strip above it.
- styles/readability.css: spacing `--s1..--s7` (scaled by density), type roles (headings
  `--inf-font-heading`, prose `--inf-font-reading` = Source Serif 4, UI Inter), `--sec` = the
  accent (one for every tab). Tabs never show a vertical scrollbar (inset-shadow underline).
- Saved profiles can be old schemas (the user's output/ has 0.2/0.3): treat every profile/index
  field as optional in the UI.
- People: show registry officers/PSCs only as TheInformant stores them. Never add people as graph
  nodes or enrich them.
- Questions: a lookup's `ask` (JobManager._asker) sets `job.question`, emits a `question` event and waits up to
  ANSWER_WAIT for `POST /api/lookups/{id}/answer`; after one unanswered question it stops asking. Questions left
  open in a profile are answered with `POST /api/companies/{n}/answers`. The Runner signature is
  `(query, options, progress, ask)`.
- Models: "Check for new models" = `POST /api/models/check` (TheInformant's `llm/catalogue.py`; no API key needed).
- Other programs (Chromium, Tesseract, Claude Code): TheInformant's `components.py` checks and installs them
  (`informant setup`); `GET /api/components`, `POST /api/components/install` (background thread, fixed commands), shown by
  `MissingParts.tsx` only when something is missing. Orpheus's setup and update scripts run it in this venv too, since
  the browser build follows this venv's Playwright version. Tests must fake `informant.components`.
- The primary button's gradient is 75/25 (accent / second accent) here as a trial; other modules are 50/50.
- Lookups are slow (minutes, local Ollama on CPU): one job at a time. The pipeline emits ~20
  stages and statuses started/progress/done/skipped/failed: the UI lists stages as they arrive.
- Per-lookup model: option `model: {backend, model}`; `services.jobs.llm_override` sets
  INFORMANT_LLM + INFORMANT_MODEL/OLLAMA_MODEL for the job.
- Ollama's /api/tags can take 2-6 s on the user's laptop: use `OllamaProbe` (20 s timeout, cached
  60 s, warmed at startup), never `list_ollama_models()` directly per request.
- Web search toggle defaults OFF (Tavily allowance). Fonts are bundled (fontsource), no CDN.
- Company page = `features/companies/CompanyPage.tsx` + `tabs/*`; tabs render only when `hasX(p)`
  finds data. Data issues (`api/services/issues.py`) classify every `notes` entry (error/warning/
  info) plus own checks; shown as banner + "Data issues" tab; lookup page shows failed stages red.
- Jobs have a `kind` (lookup | insights). Insights -> TheInformant `generate_insights` +
  `save_insights` (writes only the `insights` key). ~3 min with qwen3:4b.
- "Outdated profile" = `schema_version != current_schema`, not missing sections.
- `informant-gui up` spawns `pythonw -m informant_gui.desktop run` with CREATE_NO_WINDOW (not
  DETACHED_PROCESS: the venv pythonw is a launcher whose python.exe child would get a visible
  console) + CREATE_NEW_PROCESS_GROUP + CREATE_BREAKAWAY_FROM_JOB (uv's job object kills children),
  and matches the instance by `started_at`, not PID. `down` force-kills only an instance verified
  via /health. `--hidden` (no window) is for tests. `window.run` ends with `os._exit(0)`.
- Smoke-test lookups into a scratch folder (`informant-api --output <scratch>`) with
  `web_search: false`, `skip: ["property"]`, `llm: false`. For up/down tests set LOCALAPPDATA to a
  scratch folder so the user's running instance isn't touched.

- Charts: `lib/charts` (no app imports; moves to hub-kit): TrendChart (column = amount over a
  period, line = level at a date; labelled value + time axes, one value labelled, hover/arrow-key
  tooltip), Sankey, PeriodChart (date ranges + today line), UkMap (outline from Natural Earth via
  world-atlas, extracted to `uk-outline.json`; reference cities; nearest-dot hover). Colours via
  `style` (SVG attributes don't take CSS variables). Follow the dataviz skill specs; every chart
  keeps a table of the same data next to it. Chart colours follow encoding.ts (contracts
  `--inf-c-public`, donations `--inf-c-party`, property `--inf-e-property`, financials `--sec`).
- Tabs: Changes (p2, shown with >= 2 kept lookups; `/history`, `/changes?since=<stamp>`) and
  Public money (p7: contracts + donations). Donations/contracts no longer live in Records/Market.
- Property map: `/api/companies/{n}/places` geocodes title postcodes server-side through
  postcodes.io (only well-formed postcodes, batches of 100, disk cache in `cache_dir()`; the CSP
  stays self-only). Titles without a postcode are counted as unplaced, never guessed.

## Checks
- `uv run pytest`, `uv run ruff check src tests`, `uv run ruff format --check src tests`.
- UI: `cd ui; npm run format:check; npm run build` (runs tsc). Prettier is pinned (3.10.1).
- Real-data smoke test: `HUB_TOKEN=... uv run informant-api --port 8799`, then curl with the
  `X-Hub-Token` header. Read-only; don't start lookups against the user's output/ without asking.

## Next (agreed build order)
1. Done: API + shell, network, company tabs, data issues, insights, theme package.
2. Done: financial charts, donations (Sankey), contracts, property map (postcodes.io), changes diff.
3. Learning layer: quiz cards from structured data + FSRS scheduling, notes, comparison.
4. Extract hub-kit (contract + theme package, decouple the settings panel from app classes),
   then build the hub shell.
