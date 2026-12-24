# TheInformantGUI

Desktop GUI for [TheInformant](../TheInformant). It runs as a standalone Windows app and is built
to plug into a central hub as one module among several.

## Run

You need [uv](https://docs.astral.sh/uv/) and Node.js 20+.

```powershell
uv sync
uv run informant setup               # browser, Tesseract and Claude Code, if missing (see TheInformant)
cd ui; npm ci; npm run build; cd ..
uv run informant-gui up              # start in the background (the prompt stays free)
uv run informant-gui status          # is it running?
uv run informant-gui down            # close it
uv run informant-gui run             # or run attached to the terminal
```

The running instance is recorded in `%LOCALAPPDATA%\TheInformantGUI\instance.json` (log: `gui.log`,
browser storage: `webview\`, all in the same folder). The app uses port 47615 when it is free
(`INFORMANT_GUI_PORT` to change), so appearance settings and open tabs persist between launches.

Development (live reload):

```powershell
uv run informant-api --dev           # port 8765; prints a link with a session token
cd ui; npm run dev                   # open the printed http://localhost:5173/#token=... link
```

## Layout

```
src/informant_gui/
  hub/contract.py        hub backend contract: token guard, security headers, ports, origins
  api/app.py             create_app(): services, routers, middleware
  api/models.py          strict request models (every option typed and bounded)
  api/routes/            system (health, status, models), companies, graph, jobs
  api/services/          profiles, graph cache, LLM readiness, job queue, data issues, geocoding
  api/serve.py           `informant-api`
  desktop/               `informant-gui`: cli, instance (up/down/status), window (pywebview)
  config.py              where TheInformant and the built UI are
ui/src/
  app/                   App shell, standalone entry (main), hub export (module)
  api/                   typed API client and response types
  features/              companies (page + tabs), network, lookup, recheck
  lib/                   shared helpers (visual encoding, safe links) and charts/ (SVG chart kit)
  styles/                base tokens, profile, readability, charts, standalone page
  theme/                 theme package (moves to hub-kit): presets, provider, settings panel
manifest.json            hub contract: how to start the backend, where the UI is
```

## Security

- The API listens on 127.0.0.1 only and refuses non-loopback `Host` headers.
- Every request except `/health` and the static page needs the session token in the
  `X-Hub-Token` header. Tokens are random per launch, at least 16 characters, and never accepted
  in a URL.
- Cross-origin calls are allowed only from origins named in `HUB_ORIGIN` (the hub).
- Responses carry a strict Content-Security-Policy, `nosniff`, `no-referrer`, and API answers
  are never cached. API docs are only exposed with `--dev`.
- Request bodies are validated strictly (unknown fields refused, values typed and bounded);
  the job queue is capped.
- Saved profiles are only read through TheInformant's index, inside its output folder.
- Apart from the lookups TheInformant runs, the GUI makes one outbound call: the property map's
  postcode lookup (postcodes.io), made by the backend with validated postcodes only; the page itself can't reach other sites.
- Links from scraped data are rendered only if they are http(s) or mailto. Imported theme
  packages are sanitised before use.

## Hub contract (v1)

A backend, in any language:
- listens on `127.0.0.1:{port}` and answers `GET /health` without a token;
- needs `X-Hub-Token: {token}` on everything else (header only);
- refuses non-loopback `Host` headers, allows CORS only for `HUB_ORIGIN`;
- sends security headers (CSP with `frame-ancestors` = self + the hub).

A UI is either an ES module exporting a React component that takes `HubModuleProps`
(`apiBase`, `token`, `themePackage`, `navigate`) with styles scoped to its own root class, or a
page the hub shows in an iframe at `/#token={token}`. Backend kinds the hub will support:
`python-uv`, `dotnet`, `exe` and `url`.

## Checks

```powershell
uv run pytest; uv run ruff check src tests; uv run ruff format --check src tests
cd ui; npm run format:check; npm run build
```
