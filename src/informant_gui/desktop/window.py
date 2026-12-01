"""`informant-gui run`: start the API on loopback with a fresh session token, then open a native
window on it. The hub does the same for every app it hosts, so this is the hub in miniature."""

from __future__ import annotations

import os
import secrets
import threading
import time
from typing import Any

import httpx
import uvicorn

from ..config import default_static_dir
from ..hub import preferred_port
from . import instance

DESKTOP_PORT = int(os.environ.get("INFORMANT_GUI_PORT", "47615"))


def _wait_healthy(base: str, timeout: float = 60) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if httpx.get(f"{base}/health", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.25)
    raise RuntimeError(f"API did not become healthy at {base}")


def run(dev: str | None, debug: bool, hidden: bool = False) -> None:
    if not dev and not (default_static_dir() / "index.html").is_file():
        raise SystemExit(
            "The UI hasn't been built: run `npm install && npm run build` in ui/ "
            "(or pass --dev http://localhost:5173 with `npm run dev` running)."
        )
    if instance.is_alive(instance.read_state()):
        raise SystemExit("The Informant is already running (stop it with: uv run informant-gui down).")

    import webview

    from ..api.serve import build

    windows: list[Any] = []

    def quit_window() -> None:
        for w in windows:
            w.destroy()

    # A stable port keeps the UI on one browser origin, so its saved settings (theme, open tabs,
    # graph layout) persist between launches; any free port is used if it's taken.
    port, token = preferred_port(DESKTOP_PORT), secrets.token_urlsafe(32)
    app = build(token=token, origins=[dev] if dev else [], on_quit=quit_window)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}"
    _wait_healthy(base)
    pid = os.getpid()
    instance.write_state({"pid": pid, "port": port, "token": token, "started_at": time.time()})

    try:
        # Links to other sites open in the user's browser, never inside the app window.
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
        # The token travels in the fragment: never sent to a server, read once by the UI.
        url = f"{dev or base}/#api={base}&token={token}"
        windows.append(
            webview.create_window(
                "The Informant", url, width=1400, height=900, min_size=(960, 640), hidden=hidden
            )
        )
        # Persistent (not private) storage, kept in the user's own app-data folder.
        storage = instance.state_dir() / "webview"
        storage.mkdir(parents=True, exist_ok=True)
        webview.start(debug=debug, private_mode=False, storage_path=str(storage))
    finally:
        instance.clear_state(pid)
        server.should_exit = True
        thread.join(timeout=5)
    # A lookup still running in its worker thread would keep Python alive, invisibly, for
    # minutes. Leave now: profile saves are atomic (temp file + replace), so nothing is half-written.
    os._exit(0)
