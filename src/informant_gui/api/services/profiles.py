"""Saved profiles in TheInformant's output folder: finding, searching and reading them.

Files are only ever located through the folder's index.json by company number, and checked to
sit directly inside the output folder; a caller-supplied path is never used.
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path
from typing import Any

from informant.storage import load_index

SEARCH_FIELDS = ("name", "company_number", "description", "website", "ultimate_parent")


class NotFound(LookupError):
    pass


class Profiles:
    def __init__(self, folder: Path):
        self.folder = folder

    def entries(self) -> list[dict[str, Any]]:
        return load_index(self.folder)["companies"] if self.folder.is_dir() else []

    def search(self, q: str | None) -> list[dict[str, Any]]:
        entries = self.entries()
        if not q:
            return entries
        q = q.lower()

        def hit(e: dict[str, Any]) -> bool:
            hay = [str(e.get(f) or "") for f in SEARCH_FIELDS] + [str(s) for s in e.get("sectors") or []]
            return any(q in h.lower() for h in hay)

        return [e for e in entries if hit(e)]

    def path(self, number: str) -> Path:
        """The saved file for a company number (via the index, inside the folder only)."""
        root = self.folder.resolve()
        for entry in self.entries():
            if entry.get("company_number") == number and entry.get("file"):
                path = (self.folder / entry["file"]).resolve()
                if path.parent == root and path.suffix == ".json" and path.is_file():
                    return path
        raise NotFound(f"No saved profile for {number}")

    def raw(self, number: str) -> tuple[Path, Any]:
        path = self.path(number)
        return path, json.loads(path.read_text(encoding="utf-8"))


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


def reveal(path: Path, *, select: bool) -> None:
    """Show a file (selected) or folder in Windows Explorer. Arguments are passed as a list (no
    shell), and callers only pass paths resolved from the index inside the output folder."""
    if os.name != "nt":
        raise OSError("Only available on Windows")
    args = ["explorer", f"/select,{path}"] if select else ["explorer", str(path)]
    subprocess.Popen(args)  # noqa: S603
