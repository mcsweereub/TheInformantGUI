"""Where things are. Everything can be overridden with environment variables."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def informant_home() -> Path:
    """TheInformant's project folder (holds .env, output/, .informant_cache/, .informant_data/)."""
    if env := os.environ.get("INFORMANT_HOME"):
        return Path(env).resolve()
    import informant  # editable path install: <home>/src/informant/__init__.py

    return Path(informant.__file__).resolve().parents[2]


def default_static_dir() -> Path:
    return Path(os.environ.get("INFORMANT_GUI_STATIC") or REPO_ROOT / "ui" / "dist")


def app_data_dir() -> Path:
    """This app's own per-user folder (instance state, log, webview storage, caches)."""
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "state")
    return Path(base) / "TheInformantGUI"


def cache_dir() -> Path:
    return app_data_dir() / "cache"
