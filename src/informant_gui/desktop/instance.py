"""`informant-gui`: the standalone Windows app. Starts the API, then opens a native window on it.

    informant-gui up       start in the background and return to the prompt
    informant-gui down     close it
    informant-gui status   is it running?
    informant-gui run      run attached to this terminal (Ctrl+C or closing the window stops it)

The hub does the same thing for every app it hosts (start backend on a free port with a
session token, wait for /health, show the UI), so this file is the hub in miniature.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import httpx
import uvicorn

from .hubcontract import TOKEN_HEADER, free_port
from .settings import default_static_dir

APP_ID = "informant"
UP_TIMEOUT = 180  # seconds; first start on a busy laptop can be slow (imports, Defender scans)


# --- the running instance's state file --------------------------------------------------------

def state_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "state")
    return Path(base) / "TheInformantGUI"


def state_file() -> Path:
    return state_dir() / "instance.json"


def log_file() -> Path:
    return state_dir() / "gui.log"


def read_state() -> dict[str, Any] | None:
    try:
        return json.loads(state_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write_state(state: dict[str, Any]) -> None:
    state_dir().mkdir(parents=True, exist_ok=True)
    tmp = state_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(state), encoding="utf-8")
    os.replace(tmp, state_file())


def _clear_state(pid: int) -> None:
    state = read_state()
    if state and state.get("pid") == pid:
        state_file().unlink(missing_ok=True)


def is_alive(state: dict[str, Any] | None) -> bool:
    """The recorded instance answers /health as this app (so a reused PID is never mistaken)."""
    if not state:
        return False
    try:
        r = httpx.get(f"http://127.0.0.1:{state['port']}/health", timeout=3)
        return r.status_code == 200 and r.json().get("app") == APP_ID
    except (httpx.HTTPError, ValueError, KeyError):
        return False


# --- run: the app itself ------------------------------------------------------------------------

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
        raise SystemExit("The UI hasn't been built: run `npm install && npm run build` in ui/ "
                         "(or pass --dev http://localhost:5173 with `npm run dev` running).")
    if is_alive(read_state()):
        raise SystemExit("The Informant is already running (stop it with: uv run informant-gui down).")

    import webview

    from .api.serve import build

    windows: list[Any] = []

    def quit_window() -> None:
        for w in windows:
            w.destroy()

    port, token = free_port(), secrets.token_urlsafe(24)
    app = build(token=token, on_quit=quit_window)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}"
    _wait_healthy(base)
    pid = os.getpid()
    _write_state({"pid": pid, "port": port, "token": token, "started_at": time.time()})

    try:
        # The token travels in the fragment: never sent to a server, read once by the UI.
        url = f"{dev or base}/#api={base}&token={token}"
        windows.append(webview.create_window("The Informant", url, width=1400, height=900,
                                             min_size=(960, 640), hidden=hidden))
        webview.start(debug=debug)
    finally:
        _clear_state(pid)
        server.should_exit = True
        thread.join(timeout=5)
    # A lookup still running in its worker thread would keep Python alive, invisibly, for
    # minutes. Leave now: profile saves are atomic (temp file + replace), so nothing is half-written.
    os._exit(0)


# --- up / down / status -------------------------------------------------------------------------

def _windowless_python() -> str:
    """pythonw.exe next to the current interpreter: no console window for the background app."""
    exe = Path(sys.executable)
    w = exe.with_name("pythonw.exe")
    return str(w) if w.exists() else str(exe)


def _spawn_detached(cmd: list[str]) -> subprocess.Popen:
    """Start `cmd` so it outlives this command and its terminal.

    On Windows, `uv run` places its children in a job object that is killed when uv exits, so the
    app must also break away from that job (CREATE_BREAKAWAY_FROM_JOB). If the job forbids
    breakaway, fall back to a plain detached start (it then lives only while uv's job does)."""
    with open(log_file(), "ab") as log:
        kw: dict[str, Any] = dict(stdin=subprocess.DEVNULL, stdout=log, stderr=log, close_fds=True)
        if os.name != "nt":
            return subprocess.Popen(cmd, start_new_session=True, **kw)
        base = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            return subprocess.Popen(cmd, creationflags=base | subprocess.CREATE_BREAKAWAY_FROM_JOB, **kw)
        except OSError:
            return subprocess.Popen(cmd, creationflags=base, **kw)


def up(dev: str | None, debug: bool, hidden: bool = False) -> None:
    state = read_state()
    if is_alive(state):
        print(f"The Informant is already running (pid {state['pid']}).")
        return
    if not dev and not (default_static_dir() / "index.html").is_file():
        raise SystemExit("The UI hasn't been built: run `npm install && npm run build` in ui/.")
    state_file().unlink(missing_ok=True)  # stale (crashed) instance
    state_dir().mkdir(parents=True, exist_ok=True)
    cmd = [_windowless_python(), "-m", "informant_gui.desktop", "run"]
    cmd += ["--dev", dev] if dev else []
    cmd += ["--debug"] if debug else []
    cmd += ["--hidden"] if hidden else []
    launched = time.time()
    proc = _spawn_detached(cmd)

    print("Starting The Informant", end="", flush=True)
    deadline = time.monotonic() + UP_TIMEOUT
    while time.monotonic() < deadline:
        # Match on start time, not PID: a venv's pythonw.exe is a launcher that starts the real
        # interpreter as a child, so the app's PID differs from proc.pid.
        state = read_state()
        if state and state.get("started_at", 0) >= launched - 1 and is_alive(state):
            print(f"\nRunning (pid {state['pid']}). Stop it with: uv run informant-gui down")
            return
        if proc.poll() is not None and proc.returncode != 0 and not read_state():
            print(f"\nIt exited during startup (code {proc.returncode}). See {log_file()}")
            raise SystemExit(1)
        print(".", end="", flush=True)
        time.sleep(1)
    print(f"\nStill starting after {UP_TIMEOUT}s; check {log_file()} or run `informant-gui status`.")


def down(timeout: float = 15) -> None:
    state = read_state()
    if not state:
        print("The Informant isn't running.")
        return
    pid = state.get("pid")
    if is_alive(state):
        try:
            httpx.post(f"http://127.0.0.1:{state['port']}/api/quit",
                       headers={TOKEN_HEADER.decode(): state["token"]}, timeout=5)
        except httpx.HTTPError:
            pass
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline and is_alive(state):
            time.sleep(0.5)
        if not is_alive(state):
            state_file().unlink(missing_ok=True)
            print("Stopped.")
            return
        # Didn't close in time: it is verified as ours (answered /health as this app), so end it.
        _terminate(pid)
        state_file().unlink(missing_ok=True)
        print(f"Stopped (forced, pid {pid}).")
        return
    # Not answering: the record is stale (crash, reboot). Don't kill a PID we can't verify.
    state_file().unlink(missing_ok=True)
    print("The Informant wasn't running (cleared a stale record).")


def _terminate(pid: int | None) -> None:
    if not pid:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    else:
        import signal

        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass


def status() -> None:
    state = read_state()
    if is_alive(state):
        started = time.strftime("%H:%M", time.localtime(state.get("started_at", 0)))
        print(f"Running (pid {state['pid']}, port {state['port']}, since {started}).")
    else:
        print("Not running.")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="informant-gui", description="The Informant desktop app")
    sub = ap.add_subparsers(dest="command")
    for name, text in (("run", "run attached to this terminal (default)"),
                       ("up", "start in the background and return to the prompt")):
        p = sub.add_parser(name, help=text)
        p.add_argument("--dev", metavar="URL", help="load the UI from a dev server (e.g. http://localhost:5173)")
        p.add_argument("--debug", action="store_true", help="enable the webview dev tools")
        p.add_argument("--hidden", action="store_true", help=argparse.SUPPRESS)  # tests: no visible window
    sub.add_parser("down", help="close the running app")
    sub.add_parser("status", help="is it running?")
    args = ap.parse_args(argv)

    if args.command == "up":
        up(args.dev, args.debug, args.hidden)
    elif args.command == "down":
        down()
    elif args.command == "status":
        status()
    else:
        run(getattr(args, "dev", None), getattr(args, "debug", False), getattr(args, "hidden", False))


if __name__ == "__main__":
    main()
