"""The local HTTP API the UI talks to. Read-only over TheInformant's saved output, plus lookups."""

from __future__ import annotations

import json
import os
import threading
import time
from collections import deque
from collections.abc import Callable
from contextlib import asynccontextmanager
from importlib.metadata import version
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from informant.graph import Graph, build_graph
from informant.schema import SCHEMA_VERSION
from informant.storage import compare_snapshots, history_summary, load_index, load_saved_profile
from pydantic import BaseModel, Field

from ..hubcontract import HubGuard
from .issues import data_issues
from .jobs import JobManager, Runner, informant_runner, insights_runner

APP_ID = "informant"
SEARCH_FIELDS = ("name", "company_number", "description", "website", "ultimate_parent")


class InsightsRequest(BaseModel):
    options: dict[str, Any] = Field(default_factory=dict)


class LookupRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    options: dict[str, Any] = Field(default_factory=dict)


class GraphCache:
    """graph.build_graph reads every profile: keep the result until a profile changes."""

    def __init__(self, folder: Path):
        self.folder = folder
        self._key: tuple | None = None
        self._graph: Graph | None = None
        self._lock = threading.Lock()

    def _stamp(self) -> tuple:
        index = self.folder / "index.json"
        return (index.stat().st_mtime_ns if index.exists() else 0,)

    def get(self) -> Graph:
        with self._lock:
            key = self._stamp()
            if self._graph is None or key != self._key:
                self._graph, self._key = build_graph(self.folder), key
            return self._graph

    def invalidate(self) -> None:
        with self._lock:
            self._graph = None


def ego_subgraph(graph: Graph, focus: str, hops: int) -> dict[str, Any]:
    """Nodes within `hops` edges of `focus` (either direction), and the edges between them."""
    adj: dict[str, set[str]] = {}
    for e in graph.edges:
        adj.setdefault(e.source, set()).add(e.target)
        adj.setdefault(e.target, set()).add(e.source)
    seen = {focus: 0}
    queue = deque([focus])
    while queue:
        node = queue.popleft()
        if seen[node] >= hops:
            continue
        for nxt in adj.get(node, ()):
            if nxt not in seen:
                seen[nxt] = seen[node] + 1
                queue.append(nxt)
    nodes = [n.model_dump(mode="json") | {"hop": seen[n.id]} for n in graph.nodes if n.id in seen]
    edges = [e.model_dump(mode="json") for e in graph.edges if e.source in seen and e.target in seen]
    return {"focus": focus, "hops": hops, "nodes": nodes, "edges": edges}


class OllamaProbe:
    """Installed Ollama models, cached briefly. Ollama's /api/tags can take several seconds on a
    busy laptop (TheInformant's own check gives up after 5 s and reports "not running"), and the
    UI asks often, so: a longer timeout, one request at a time, and the answer reused for a minute."""

    TTL = 60.0
    TIMEOUT = 20.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._at = -1e9
        self._models: list[Any] | None = None

    def models(self) -> list[Any] | None:
        from informant.llm.models import list_ollama_models

        with self._lock:
            if time.monotonic() - self._at > self.TTL:
                with httpx.Client(timeout=self.TIMEOUT) as http:
                    self._models = list_ollama_models(http)
                self._at = time.monotonic()
            return self._models


def llm_status(probe: OllamaProbe, backend: str | None = None, model: str | None = None) -> dict[str, Any]:
    """Can this model (default: the configured one) be used right now?"""
    from informant.llm.models import current_model

    if not (backend and model):
        backend, model = current_model()
    if backend == "claude":
        return {"backend": backend, "model": model, "ready": bool(os.environ.get("ANTHROPIC_API_KEY")),
                "problem": None if os.environ.get("ANTHROPIC_API_KEY") else "ANTHROPIC_API_KEY is not set"}
    installed = probe.models()
    if installed is None:
        return {"backend": backend, "model": model, "ready": False,
                "problem": "Ollama isn't running: start it, or untick LLM"}
    if not any(m.model == model or m.model == f"{model}:latest" for m in installed):
        return {"backend": backend, "model": model, "ready": False,
                "problem": f"Ollama model {model} isn't installed (ollama pull {model})"}
    return {"backend": backend, "model": model, "ready": True, "problem": None}


def _empty(v: Any) -> bool:
    if isinstance(v, dict):
        return all(_empty(x) for k, x in v.items() if k != "sources")
    return v in (None, "", [], {}, 0, False)


def unreadable_sections(path: Path, dumped: dict[str, Any]) -> list[str]:
    """Top-level sections that hold data in the saved file but came back empty after
    TheInformant's lenient loading (an older schema it can no longer read)."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return sorted(k for k, v in raw.items() if not _empty(v) and _empty(dumped.get(k)))


def reveal(path: Path, select: bool) -> dict[str, Any]:
    if os.name != "nt":
        raise HTTPException(501, {"code": "unsupported", "message": "Only available on Windows"})
    import subprocess

    args = ["explorer", f"/select,{path}"] if select else ["explorer", str(path)]
    subprocess.Popen(args)  # noqa: S603 - path comes from the index, inside the output folder
    return {"ok": True, "path": str(path)}


def _matches(entry: dict[str, Any], q: str) -> bool:
    q = q.lower()
    hay = [str(entry.get(f) or "") for f in SEARCH_FIELDS] + list(entry.get("sectors") or [])
    return any(q in h.lower() for h in hay)


def create_app(output_dir: Path, *, runner: Runner | None = None, insights: Runner | None = None,
               token: str | None = None,
               static_dir: Path | None = None, warm: bool = False,
               on_quit: Callable[[], None] | None = None) -> CORSMiddleware:
    graphs = GraphCache(output_dir)
    ollama = OllamaProbe()
    jobs = JobManager({"lookup": runner or informant_runner(output_dir),
                       "insights": insights or insights_runner(output_dir)}, on_saved=graphs.invalidate)
    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if warm:
            # Load the LLM modules and ask Ollama once in the background, so the first visit to
            # New lookup / Recheck doesn't wait on slow imports and a slow /api/tags.
            threading.Thread(target=ollama.models, name="warm-ollama", daemon=True).start()
        yield
        jobs.shutdown()

    app = FastAPI(title="TheInformant API", version=version("informant-gui"), lifespan=lifespan)
    app.state.jobs = jobs

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "app": APP_ID, "version": app.version}

    @app.get("/api/status")
    def status(backend: str | None = None, model: str | None = None) -> dict[str, Any]:
        """Is a lookup likely to work (optionally with this model)? Says whether keys are set,
        never their values."""
        if backend is not None and backend not in ("claude", "ollama"):
            raise HTTPException(422, {"code": "bad_backend", "message": "backend must be claude or ollama"})
        return {"output_dir": str(output_dir), "companies_house_key": bool(os.environ.get("COMPANIES_HOUSE_API_KEY")),
                "llm": llm_status(ollama, backend, model), "running": any(j.status in ("queued", "running") for j in jobs.all())}

    @app.get("/api/models")
    def models() -> dict[str, Any]:
        """Models a lookup can use: Claude (paid, needs a key) and installed Ollama models (free)."""
        from informant.llm.models import CLAUDE_MODELS, ModelOption, current_model

        local = ollama.models()
        options = [ModelOption("claude", m, n) for m, n in CLAUDE_MODELS] + (local or [])
        ollama_running = local is not None
        has_key = bool(os.environ.get("ANTHROPIC_API_KEY"))
        backend, model = current_model()
        return {"current": {"backend": backend, "model": model}, "ollama_running": ollama_running,
                "models": [{"backend": o.backend, "model": o.model, "notes": o.notes,
                            "available": has_key if o.backend == "claude" else True} for o in options]}

    if on_quit is not None:
        @app.post("/api/quit", status_code=202)
        def quit_app() -> dict[str, Any]:
            """Close the desktop window (used by `informant-gui down`). Token-protected like
            every /api route; only registered when a launcher supplies `on_quit`."""
            threading.Timer(0.2, on_quit).start()  # reply first, then close
            return {"ok": True}

    # --- saved companies ------------------------------------------------------------------

    @app.get("/api/companies")
    def companies(q: str | None = None) -> dict[str, Any]:
        entries = load_index(output_dir)["companies"] if output_dir.is_dir() else []
        if q:
            entries = [e for e in entries if _matches(e, q)]
        return {"companies": entries, "count": len(entries), "current_schema": SCHEMA_VERSION,
                "output_dir": str(output_dir)}

    def saved_file(number: str) -> Path:
        """The saved profile file for a company number, via the folder's index (never a
        caller-supplied path), checked to sit inside the output folder."""
        for entry in (load_index(output_dir)["companies"] if output_dir.is_dir() else []):
            if entry.get("company_number") == number and entry.get("file"):
                path = (output_dir / entry["file"]).resolve()
                if path.parent == output_dir.resolve() and path.is_file():
                    return path
        raise HTTPException(404, {"code": "not_found", "message": f"No saved profile for {number}"})

    @app.get("/api/companies/{number}")
    def company(number: str) -> dict[str, Any]:
        found = load_saved_profile(output_dir, number)
        if found is None:
            raise HTTPException(404, {"code": "not_found", "message": f"No saved profile for {number}"})
        profile, path = found
        dumped = profile.model_dump(mode="json")
        unreadable = unreadable_sections(path, dumped)
        return {"file": path.name, "path": str(path.resolve()), "output_dir": str(output_dir),
                "history": history_summary(output_dir, number), "current_schema": SCHEMA_VERSION,
                "unreadable_sections": unreadable, "profile": dumped,
                "issues": data_issues(dumped, current_schema=SCHEMA_VERSION, unreadable=unreadable)}

    @app.post("/api/companies/{number}/insights", status_code=202)
    def start_insights(number: str, req: InsightsRequest) -> dict[str, Any]:
        """Write insights on the saved profile with the LLM (queued like a lookup)."""
        saved_file(number)  # 404 if there's no saved profile
        try:
            return jobs.submit(number, req.options, kind="insights").summary()
        except ValueError as e:
            raise HTTPException(422, {"code": "bad_options", "message": str(e)}) from e

    @app.get("/api/companies/{number}/raw")
    def company_raw(number: str) -> dict[str, Any]:
        """The saved file exactly as written (older schemas included), not the re-validated profile."""
        path = saved_file(number)
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise HTTPException(500, {"code": "unreadable", "message": str(e)}) from e
        return {"file": path.name, "path": str(path), "bytes": path.stat().st_size, "json": data}

    @app.post("/api/companies/{number}/reveal", status_code=202)
    def reveal_company(number: str) -> dict[str, Any]:
        """Show the saved file in Windows Explorer (local desktop action)."""
        return reveal(saved_file(number), select=True)

    @app.post("/api/output/reveal", status_code=202)
    def reveal_output() -> dict[str, Any]:
        if not output_dir.is_dir():
            raise HTTPException(404, {"code": "not_found", "message": f"{output_dir} doesn't exist yet"})
        return reveal(output_dir.resolve(), select=False)

    @app.get("/api/companies/{number}/changes")
    def changes(number: str) -> dict[str, Any]:
        comparison = compare_snapshots(output_dir, number)
        return {"changes": comparison.model_dump(mode="json") if comparison else None}

    # --- relationship graph ---------------------------------------------------------------

    @app.get("/api/graph")
    def graph(focus: str | None = None, hops: int = 2) -> dict[str, Any]:
        g = graphs.get()
        if focus is None:
            return g.model_dump(mode="json")
        if g.node(focus) is None:
            raise HTTPException(404, {"code": "not_found", "message": f"No graph node {focus}"})
        return ego_subgraph(g, focus, max(1, min(hops, 4)))

    # --- lookups --------------------------------------------------------------------------

    @app.post("/api/lookups", status_code=202)
    def start_lookup(req: LookupRequest) -> dict[str, Any]:
        try:
            return jobs.submit(req.query.strip(), req.options).summary()
        except ValueError as e:
            raise HTTPException(422, {"code": "bad_options", "message": str(e)}) from e

    @app.get("/api/lookups")
    def list_lookups() -> dict[str, Any]:
        return {"lookups": [j.summary() for j in jobs.all()]}

    @app.get("/api/lookups/{job_id}")
    def get_lookup(job_id: str) -> dict[str, Any]:
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(404, {"code": "not_found", "message": "No such lookup"})
        return job.summary() | {"events": job.events}

    @app.get("/api/lookups/{job_id}/events")
    def lookup_events(job_id: str) -> StreamingResponse:
        """Server-sent events: each progress event, then a final `end` event with the job."""
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(404, {"code": "not_found", "message": "No such lookup"})

        def stream():
            sent = 0
            while True:
                new, finished = jobs.events_since(job, sent, timeout=15)
                for ev in new:
                    yield f"data: {json.dumps(ev, ensure_ascii=False, default=str)}\n\n"
                sent += len(new)
                if finished and not new:
                    yield f"event: end\ndata: {json.dumps(job.summary(), default=str)}\n\n"
                    return
                if not new:
                    yield ": keep-alive\n\n"

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache"})

    # --- the built UI (standalone mode) ---------------------------------------------------

    # The page shell and its bundled assets hold no data and must load before the UI can
    # send the token, so they're open; every /api route still needs it.
    if static_dir and (static_dir / "index.html").is_file():
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="ui")
    guarded = HubGuard(app, token=token, open_paths=frozenset({"/", "/index.html", "/favicon.svg"}),
                       open_prefixes=("/assets/",))
    # In the hub (and the Vite dev server) the UI is served from another localhost port, so
    # loopback origins may call us; the token is still required. CORS sits outside the guard
    # so browser preflights (which never carry the token) are answered.
    return CORSMiddleware(guarded, allow_origin_regex=r"^http://(localhost|127\.0\.0\.1):\d+$",
                          allow_methods=["GET", "POST"], allow_headers=["X-Hub-Token", "Content-Type"])
