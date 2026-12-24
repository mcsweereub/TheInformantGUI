"""The local HTTP API the UI talks to: read-only over TheInformant's saved output, plus jobs."""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterable
from contextlib import asynccontextmanager
from importlib.metadata import version
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from ..hub import HubGuard, SecurityHeaders
from .deps import Services
from .routes import companies, graph, jobs, system
from .services.components import Components
from .services.geo import Geocoder
from .services.graph import GraphCache
from .services.jobs import JobManager, Runner, informant_runner, insights_runner
from .services.llm import OllamaProbe
from .services.profiles import Profiles

# The page shell and its bundled assets hold no data and must load before the UI can send the
# token, so they're served without it; every /api route needs it.
OPEN_PATHS = frozenset({"/", "/index.html", "/favicon.svg"})
OPEN_PREFIXES = ("/assets/",)


def create_app(
    output_dir: Path,
    *,
    token: str,
    origins: Iterable[str] = (),
    runner: Runner | None = None,
    insights: Runner | None = None,
    static_dir: Path | None = None,
    warm: bool = False,
    on_quit: Callable[[], None] | None = None,
    docs: bool = False,
    geocoder: Geocoder | None = None,
):
    """The API as an ASGI app, wrapped (outermost first) in security headers, CORS for the given
    origins only, and the token guard. `docs` exposes /docs (development only)."""
    origins = list(origins)
    graphs = GraphCache(output_dir)
    svc = Services(
        output_dir=output_dir,
        profiles=Profiles(output_dir),
        graphs=graphs,
        ollama=OllamaProbe(),
        jobs=JobManager(
            {
                "lookup": runner or informant_runner(output_dir),
                "insights": insights or insights_runner(output_dir),
            },
            on_saved=graphs.invalidate,
        ),
        geocoder=geocoder or Geocoder(),
        components=Components(),
        on_quit=on_quit,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if warm:
            # Load the LLM modules and ask Ollama once in the background, so the first visit to
            # New lookup / Recheck doesn't wait on slow imports and a slow /api/tags.
            threading.Thread(target=svc.ollama.models, name="warm-ollama", daemon=True).start()
        yield
        svc.jobs.shutdown()

    app = FastAPI(
        title="TheInformant API",
        version=version("informant-gui"),
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.state.services = svc
    for module in (system, companies, graph, jobs):
        app.include_router(module.router)
    if static_dir and (static_dir / "index.html").is_file():
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="ui")

    wrapped = HubGuard(app, token, open_paths=OPEN_PATHS, open_prefixes=OPEN_PREFIXES)
    if origins:
        # CORS sits outside the guard so browser preflights (which never carry the token) are answered.
        wrapped = CORSMiddleware(
            wrapped,
            allow_origins=origins,
            allow_methods=["GET", "POST"],
            allow_headers=["X-Hub-Token", "Content-Type"],
        )
    return SecurityHeaders(wrapped, origins=origins)
