"""The other programs lookups use (TheInformant's components.py): what's missing, and installing it
in the background, since a download can take minutes."""

from __future__ import annotations

import threading
from typing import Any


class Components:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._found: list[Any] | None = None
        self._errors: dict[str, str] = {}
        self._installing: str | None = None  # the name of the one being installed
        self._busy = False

    def status(self) -> dict[str, Any]:
        from informant import components

        with self._lock:
            # While installing, the last answer stands. Otherwise look again until nothing is missing,
            # so something installed by hand is noticed.
            look = not self._busy and (self._found is None or any(c.state != "ok" for c in self._found))
        if look:
            found = components.check()
            with self._lock:
                if not self._busy:
                    self._found = found
        with self._lock:
            return {
                "components": [c.to_dict() | {"error": self._errors.get(c.id)} for c in self._found or []],
                "busy": self._busy,
                "installing": self._installing,
            }

    def install(self) -> dict[str, Any]:
        """Start installing whatever is missing (a second click changes nothing)."""
        self.status()
        with self._lock:
            start = not self._busy
            if start:
                self._busy, self._errors = True, {}
        if start:
            threading.Thread(target=self._work, name="install-components", daemon=True).start()
        return self.status()

    def _work(self) -> None:
        from informant import components

        def started(c: Any) -> None:
            with self._lock:
                self._installing = c.name

        with self._lock:
            found = self._found or []
        try:
            found, errors = components.install_missing(on_start=started)
        except Exception as e:  # say so on the page rather than showing "Installing" for ever
            errors = {c.id: f"unexpected error ({type(e).__name__})" for c in found if c.state == "missing"}
        with self._lock:
            self._found, self._errors = found, errors
            self._busy, self._installing = False, None
