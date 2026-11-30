# TheInformantGUI

GUI for ../TheInformant (Python CLI; see its CLAUDE.md for the data, schema and ground rules).
The user plans a central hub hosting all their program GUIs. This app must work both standalone
(pywebview window) and as a hub module. Chosen design (2026-11-22): pywebview + React + FastAPI;
hub loads React module packages, with an iframe fallback; backends are language-agnostic (most
Python, some C#) via the manifest `backend.kind`.

## Rules
- Never put GUI code in TheInformant. Import its library (`informant.pipeline`, `storage`, `graph`)
  via the uv path dependency; don't shell out to the CLI.
- The API runs with TheInformant's folder as cwd (`serve.build`): its .env, output/, cache and
  .informant_data/ are relative paths there.
- Keep `hubcontract.py` generic (no informant imports): it moves into a shared hub-kit package.
- UI styles stay scoped under `.inf` and use `--inf-*` variables. No global CSS, no router that
  touches the URL (the hub owns it). The same colour means the same thing everywhere (encoding.ts).
- Theme package = `ui/src/theme/` (no app imports; moves to hub-kit): ThemePackage (9 colours,
  8-colour categorical palette, fonts ui/reading/heading, radius, density), built-in presets,
  `ThemeProvider` (settings in localStorage `hub.theme.v1`, follow-system dark), `themeVars()` ->
  `--hub-*` on the `.inf` root (+ `data-mode`), `ThemeSettingsPanel` (pickers, contrast + OKLab
  similarity checks, import/export JSON). styles.css maps `--inf-*` from `--hub-*` (fallbacks =
  Informant Light). Never hard-code colours: use tokens or palette slots `--inf-p0..p7`
  (presets.SLOT: overview 0, people 1, timeline 2, records 3, market 4, financials 5, insights 6).
  New palettes must pass the dataviz validate_palette.js on their surface.
- readability.css: spacing rhythm `--s1..--s7` (scaled by density), type roles (headings
  `--inf-font-heading`, prose `--inf-font-reading` = Source Serif 4, UI Inter), `--sec` = the
  current tab's palette colour (tab dot/underline, section marker, h4 tint). Tabs never show a
  vertical scrollbar (underline is an inset shadow, overflow-y hidden).
- Sidebar collapses (localStorage `informant.nav.collapsed`); Appearance opens from bottom-left.
- Saved profiles can be old schemas (the user's output/ is 0.2/0.3; index entries may lack
  `flags` etc.): treat every profile/index field as optional in the UI.
- People: show registry officers/PSCs only as TheInformant stores them. Never add people as graph
  nodes or enrich them.
- Lookups are slow (minutes, local Ollama on CPU): one job at a time, progress via SSE.
  The pipeline emits ~20 stages (incl. `registry_details`) and statuses started/progress/done/
  skipped/failed: the UI lists stages as they arrive (labels in LookupPanel), never a fixed list.
- `/api/status[?backend=&model=]` reports whether keys are set (never values) and whether that
  LLM is ready. `/api/models` lists Claude + installed Ollama models.
- Per-lookup model: option `model: {backend, model}`; `jobs.llm_override` sets INFORMANT_LLM +
  INFORMANT_MODEL/OLLAMA_MODEL for the job (TheInformant reads them at call time; one job at a time).
- Ollama's /api/tags can take 2-6 s on the user's laptop (TheInformant's 5 s check then says "not
  running"): use `OllamaProbe` (20 s timeout, cached 60 s, warmed at startup), never call
  `list_ollama_models()` directly per request.
- Tabs: Companies, Network, New lookup, Recheck (select saved companies to re-run; queued).
  Web search toggle defaults OFF (Tavily allowance). Font: Inter via @fontsource-variable/inter
  (bundled, no CDN). `standalone.css` (main.tsx only) removes the body margin; the module never
  styles html/body.
- Company profile = `views/CompanyCard.tsx` shell + one file per tab in `views/company/` (Overview,
  Timeline, Financials, People, Market, Records, Sources, JsonView; shared blocks in `parts.tsx`).
  Tabs only render when `hasX(p)` finds data. `profileWarnings` explains thin profiles (LLM failure
  from `website.notes`, outdated schema, `unreadable_sections`, PDF-only accounts).
  `/api/companies/{n}` returns `path` + `unreadable_sections` (raw sections the lenient loader
  dropped); `/raw` serves the file as written; `/reveal` + `/api/output/reveal` open Explorer
  (paths only via the index, checked inside the output folder).
- Data issues: `api/issues.py` `data_issues()` classifies every `notes` entry (error = a step
  failed, warning = skipped/capped/doubtful, info; "no X found" is info) and adds checks (LLM
  failure reason, old schema, unreadable sections, PDF-only accounts, web mentions not naming the
  company, stale insights). Returned by `/api/companies/{n}` (`issues`) and in a lookup job's
  result (`issues`, `errors`, `warnings`). UI: red banner + "Data issues" tab; lookup page shows
  failed stages in solid red with reasons, and re-shows a lookup that finished in the last 15 min.
- Jobs have a `kind` (lookup | insights), one shared single-worker queue. Insights:
  `POST /api/companies/{n}/insights {options: {model}}` -> TheInformant `generate_insights` +
  `save_insights` (writes only the `insights` key into the saved JSON). ~3 min with qwen3:4b.
- Company tabs: "Open in tab" pins a company to a strip at the top (localStorage
  `informant.pinned`), kept until closed with ×.
- Timeline colours: the dataviz reference categorical palette, first 7 slots in fixed order,
  validated light (#fff) and dark (#191b1f) with validate_palette.js; every event also shows its
  type as text (light-mode contrast WARN for 4 slots needs that).
- Network: each edge type has a unique colour/dash/arrow (`EDGE_TYPES` in encoding.ts); labels
  are screen-constant (font / zoom); positions in localStorage `informant.graph.positions.v2`.
- `displayName()` title-cases ALL-CAPS register names; `personName()` flips "SURNAME, Forenames".
- "Outdated profile" = `schema_version != current_schema` (from the company endpoint), not
  missing sections: small companies have no turnover, PDF-only accounts have no figures.
- `informant-gui up|down|status|run`. `up` spawns `pythonw -m informant_gui.desktop run` detached
  WITH `CREATE_BREAKAWAY_FROM_JOB` (uv run's job object kills children when uv exits), and
  matches the instance by `started_at`, not PID (the venv pythonw.exe is a launcher, so the app
  is its child). `down` only force-kills an instance verified via /health. `--hidden` (no
  window) is for tests.
- desktop.py ends with `os._exit(0)`: a running lookup thread would otherwise keep the process
  alive invisibly after the window closes (saves are atomic, so this is safe).
- Smoke-test lookups into a scratch folder (`informant-api --output <scratch>`) with
  `web_search: false` (the user's Tavily allowance is limited), `skip: ["property"]`, `llm: false`.

## Checks
- `uv run pytest`, `uv run ruff check src tests`; UI: `cd ui; npm run build` (runs tsc).
- Real-data smoke test: `uv run informant-api --port 8799`, then curl /api/companies, /api/graph.
  Read-only; don't start lookups against the user's output/ without asking.

## Next (agreed build order)
1. (in progress) API + shell: list, card, network, lookup.
2. Network polish + unified timeline (history, filings, charges, capital, news).
3. Financials, donations (Sankey), contracts, property map (postcodes.io), changes diff.
4. Learning layer: quiz cards from structured data + FSRS scheduling, notes, comparison.
5. Extract hub-kit (contract + design tokens), then build the hub shell.
