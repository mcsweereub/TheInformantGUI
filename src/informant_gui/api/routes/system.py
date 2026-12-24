"""Health, readiness, models, the output folder and the desktop quit hook."""

from __future__ import annotations

import os
import threading
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request

from ..deps import Services, services
from ..errors import api_error, not_found
from ..services.llm import check_for_models, llm_status, model_list
from ..services.profiles import reveal

APP_ID = "informant"
router = APIRouter()
Svc = Annotated[Services, Depends(services)]


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    return {"status": "ok", "app": APP_ID, "version": request.app.version}


@router.get("/api/status")
def status(
    svc: Svc,
    backend: Literal["claude_code", "claude", "ollama"] | None = None,
    model: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9._:/-]{1,100}$")] = None,
) -> dict[str, Any]:
    """Is a lookup likely to work (optionally with this model)? Says whether keys are set, never their values."""
    return {
        "output_dir": str(svc.output_dir),
        "companies_house_key": bool(os.environ.get("COMPANIES_HOUSE_API_KEY")),
        "llm": llm_status(svc.ollama, backend, model),
        "running": any(j.status in ("queued", "running") for j in svc.jobs.all()),
    }


@router.get("/api/models")
def models(svc: Svc) -> dict[str, Any]:
    return model_list(svc.ollama)


@router.post("/api/models/check")
def check_models(svc: Svc) -> dict[str, Any]:
    """Ask Claude Code (and the API, if a key is set) which models exist now. Takes a few seconds."""
    return check_for_models(svc.ollama)


@router.get("/api/components")
def components(svc: Svc) -> dict[str, Any]:
    """The other programs lookups use: which are installed, and how an install is going."""
    return svc.components.status()


@router.post("/api/components/install", status_code=202)
def install_components(svc: Svc) -> dict[str, Any]:
    """Install the missing ones, from a fixed list with fixed commands: nothing comes from the request."""
    return svc.components.install()


@router.post("/api/output/reveal", status_code=202)
def reveal_output(svc: Svc) -> dict[str, Any]:
    if not svc.output_dir.is_dir():
        raise not_found(f"{svc.output_dir} doesn't exist yet")
    try:
        reveal(svc.output_dir.resolve(), select=False)
    except OSError as e:
        raise api_error(501, "unsupported", str(e)) from e
    return {"ok": True}


@router.post("/api/quit", status_code=202)
def quit_app(svc: Svc) -> dict[str, Any]:
    """Close the desktop window (used by `informant-gui down`). Only works when a launcher
    supplied a quit hook; token-protected like every /api route."""
    if svc.on_quit is None:
        raise not_found("No window to close")
    threading.Timer(0.2, svc.on_quit).start()  # reply first, then close
    return {"ok": True}
