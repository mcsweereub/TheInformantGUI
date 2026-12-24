"""Which LLMs a lookup can use, and whether the chosen one is ready."""

from __future__ import annotations

import threading
import time
from typing import Any

import httpx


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


def api_key_state() -> str:
    """missing, ok, rejected or unknown. A key not tried yet is tested by reading Anthropic's
    model list, which is free; the answer is remembered until the app closes."""
    from informant.llm.backends import claude

    state = claude.key_state()
    return claude.list_models()[0] if state == "unknown" else state


_checking = threading.Lock()


def check_for_models(probe: OllamaProbe) -> dict[str, Any]:
    """Look for new Claude models, and return the updated list with what was found."""
    from informant.llm.catalogue import check_models
    from informant.llm.models import claude_options

    with _checking:  # a second click waits for the first check rather than starting its own
        check = check_models([o.model for o in claude_options()])
    return model_list(probe) | {"check": check.to_dict()}


def llm_status(probe: OllamaProbe, backend: str | None = None, model: str | None = None) -> dict[str, Any]:
    """Can this model (default: the configured one) be used right now? Never reveals key values."""
    from informant.llm.models import current_model

    if not (backend and model):
        backend, model = current_model()
    if backend == "claude_code":
        from informant.llm.models import claude_code_installed

        found = claude_code_installed()
        return {
            "backend": backend,
            "model": model,
            "ready": found,
            "problem": None if found else "Claude Code wasn't found: install it and sign in once",
        }
    if backend == "claude":
        from informant.llm.models import claude_code_installed

        state = api_key_state()
        problem = {
            "missing": "ANTHROPIC_API_KEY is not set",
            "rejected": "Anthropic rejected your ANTHROPIC_API_KEY",
        }.get(state)
        if problem and claude_code_installed():
            problem += ", so your Claude plan will be used through Claude Code instead"
        return {"backend": backend, "model": model, "ready": problem is None, "problem": problem}
    installed = probe.models()
    if installed is None:
        return {
            "backend": backend,
            "model": model,
            "ready": False,
            "problem": "Ollama isn't running: start it, or untick LLM",
        }
    if not any(m.model == model or m.model == f"{model}:latest" for m in installed):
        return {
            "backend": backend,
            "model": model,
            "ready": False,
            "problem": f"Ollama model {model} isn't installed (ollama pull {model})",
        }
    return {"backend": backend, "model": model, "ready": True, "problem": None}


def model_list(probe: OllamaProbe) -> dict[str, Any]:
    """Claude models through Claude Code (your plan) and the API (paid, need a key), and installed
    Ollama models (free)."""
    from informant.llm.backends.claude import key_state
    from informant.llm.catalogue import load_check
    from informant.llm.models import claude_code_installed, claude_options, current_model

    local = probe.models()
    options = claude_options() + (local or [])
    available = {"claude_code": claude_code_installed(), "claude": key_state() in ("ok", "unknown")}
    backend, model = current_model()
    checked = load_check()
    return {
        "current": {"backend": backend, "model": model},
        "ollama_running": local is not None,
        "checked_at": checked.checked_at if checked else None,
        "models": [
            {
                "backend": o.backend,
                "model": o.model,
                "notes": o.notes,
                "available": available.get(o.backend, True),
            }
            for o in options
        ],
    }
