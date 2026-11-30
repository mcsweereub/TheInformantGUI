# TheInformantGUI

Desktop GUI for [TheInformant](../TheInformant). It runs as a standalone Windows app, and it is
built to plug into a central hub as one module among several.

```
src/informant_gui/
  hubcontract.py   backend contract helper (loopback-only, /health, session token); moves to hub-kit later
  settings.py      where TheInformant lives (INFORMANT_HOME, default: the installed informant package)
  api/app.py       FastAPI: saved companies, profiles, changes, graph (+ ego subgraph), lookup jobs (SSE)
  api/jobs.py      background lookups, one at a time, with progress events
  api/serve.py     `informant-api --port N`: what the hub / launcher starts
  desktop.py       `informant-gui`: starts the API on a free port with a token, opens a pywebview window
ui/                React + Vite
  src/module.tsx   hub export: <InformantModule apiBase token theme navigate/> + manifest
  src/main.tsx     standalone entry (reads #api=&token= from the launcher)
  src/encoding.ts  one colour/shape vocabulary for all views
  src/views/       CompanyList, CompanyCard, NetworkView (Cytoscape), LookupPanel
manifest.json      hub contract: how to start the backend, where the module / iframe UI is
```

## Run

You need [uv](https://docs.astral.sh/uv/) and Node.js 20+ (`winget install OpenJS.NodeJS.LTS`).

```powershell
uv sync
cd ui; npm install; npm run build; cd ..
uv run informant-gui up              # start the desktop app in the background (prompt stays free)
uv run informant-gui status          # is it running?
uv run informant-gui down            # close it
uv run informant-gui run             # or: run attached to the terminal
```

`up` records the running instance in `%LOCALAPPDATA%\TheInformantGUI\instance.json` (log:
`gui.log` next to it). `down` asks the app to close its window (token-protected `/api/quit`) and
only force-stops it if it doesn't close within 15 s.

Development (live reload):
```powershell
uv run informant-api                 # port 8765, no token
cd ui; npm run dev                   # http://localhost:5173 (proxies /api to 8765)
uv run informant-gui run --dev http://localhost:5173 --debug   # optional: the same, in the native window
```

Tests: `uv run pytest`. Lint: `uv run ruff check src tests`.

## Hub contract (v1)

A backend, in any language:
- listens on `127.0.0.1:{port}`;
- answers `GET /health` without a token;
- needs `X-Hub-Token: {token}` (or `?token=` for EventSource) on everything else;
- refuses non-loopback `Host` headers;
- allows CORS from loopback origins only.

A UI is either:
- an ES module exporting a React component that takes `HubModuleProps`
  (`apiBase`, `token`, `theme`, `navigate`), with styles scoped to its own root class; or
- a page that the hub shows in an iframe at `/#token={token}`.

`manifest.json` declares which of these the app supports. Backend kinds the hub will
support: `python-uv`, `dotnet`, `exe` and `url`.
