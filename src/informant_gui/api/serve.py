"""`informant-api`: run the API on 127.0.0.1 (what the hub and the desktop launcher start)."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import uvicorn
from dotenv import load_dotenv

from ..settings import default_static_dir, informant_home
from .app import create_app


def build(port_home: Path | None = None, output: Path | None = None, static: Path | None = None,
          token: str | None = None, on_quit=None):
    """Use TheInformant's folder as the working directory: its .env, output/, cache and
    property data are all relative to it, exactly as when its own CLI runs."""
    home = port_home or informant_home()
    os.chdir(home)
    load_dotenv(home / ".env", override=False)
    out = output or Path(os.environ.get("INFORMANT_OUTPUT_DIR") or "output")
    return create_app(out.resolve(), token=token, static_dir=static or default_static_dir(), warm=True,
                      on_quit=on_quit)


def main() -> None:
    ap = argparse.ArgumentParser(description="TheInformant local API (hub backend contract).")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--home", type=Path, help="TheInformant project folder (default: INFORMANT_HOME "
                    "or the folder of the installed informant package)")
    ap.add_argument("--output", type=Path, help="profiles folder (default: <home>/output)")
    ap.add_argument("--static", type=Path, help="built UI folder to serve (default: ui/dist)")
    args = ap.parse_args()
    app = build(args.home, args.output, args.static)
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="info")


if __name__ == "__main__":
    main()
