"""The background instance: `up` starts it detached, `down` closes it, `status` reports on it.

The running app records {pid, port, token, started_at} in %LOCALAPPDATA%\\TheInformantGUI\\
instance.json (the user's own profile folder). `down` only ever stops an instance that answers
/health as this app, so a reused PID is never killed by mistake.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx

from ..config import default_static_dir
from ..hub import TOKEN_HEADER

APP_ID = "informant"
UP_TIMEOUT = 180  # seconds; first start on a busy laptop can be slow (imports, Defender scans)


def state_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "state")
    return Path(base) / "TheInformantGUI"


def state_file() -> Path:
    return state_dir() / "instance.json"


def log_file() -> Path:
    return state_dir() / "gui.log"


def read_state() -> dict[str, Any] | None:
    try:
        state = json.loads(state_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    ok = isinstance(state, dict) and isinstance(state.get("port"), int) and 0 < state["port"] < 65536
    return state if ok else None


def write_state(state: dict[str, Any]) -> None:
    """Atomic write; readable by this user only on POSIX (on Windows the profile folder's ACL
    already limits it to the user)."""
    state_dir().mkdir(parents=True, exist_ok=True)
    tmp = state_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(state), encoding="utf-8")
    if os.name != "nt":
        os.chmod(tmp, 0o600)
    os.replace(tmp, state_file())


def clear_state(pid: int) -> None:
    state = read_state()
    if state and state.get("pid") == pid:
        state_file().unlink(missing_ok=True)


def is_alive(state: dict[str, Any] | None) -> bool:
    """The recorded instance answers /health as this app."""
    if not state:
        return False
    try:
        r = httpx.get(f"http://127.0.0.1:{state['port']}/health", timeout=3)
        return r.status_code == 200 and r.json().get("app") == APP_ID
    except (httpx.HTTPError, ValueError, KeyError):
        return False


def _windowless_python() -> str:
    """pythonw.exe next to the current interpreter: no console window for the background app."""
    exe = Path(sys.executable)
    w = exe.with_name("pythonw.exe")
    return str(w) if w.exists() else str(exe)


def _spawn_detached(cmd: list[str]) -> subprocess.Popen:
    """Start `cmd` so it outlives this command and its terminal.

    On Windows, `uv run` places its children in a job object that is killed when uv exits, so the
    app must also break away from that job (CREATE_BREAKAWAY_FROM_JOB). If the job forbids
    breakaway, fall back to a plain start (it then lives only while uv's job does)."""
    with open(log_file(), "ab") as log:
        kw: dict[str, Any] = dict(stdin=subprocess.DEVNULL, stdout=log, stderr=log, close_fds=True)
        if os.name != "nt":
            return subprocess.Popen(cmd, start_new_session=True, **kw)
        # A hidden console, not DETACHED_PROCESS: the venv's pythonw.exe is a launcher that starts
        # the real interpreter as python.exe (a console program). With no console to inherit,
        # Windows would open a visible console window for it; a hidden one is inherited instead.
        base = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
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
            httpx.post(
                f"http://127.0.0.1:{state['port']}/api/quit",
                headers={TOKEN_HEADER.decode(): str(state.get("token", ""))},
                timeout=5,
            )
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
    if not isinstance(pid, int) or pid <= 0:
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
