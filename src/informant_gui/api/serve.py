"""`informant-api`: run the API on 127.0.0.1 (what the hub and the desktop launcher start).

The session token comes from HUB_TOKEN (set by the hub or launcher). Run by hand without one, a
random token is generated and printed, with a link that hands it to the UI; it is never optional.
"""

from __future__ import annotations

import argparse
import os
import secrets
from pathlib import Path

import uvicorn
from dotenv import load_dotenv

from ..config import default_static_dir, informant_home
from ..hub import ORIGIN_ENV, TOKEN_ENV, parse_origins
from .app import create_app

DEV_UI = "http://localhost:5173"


def build(
    home: Path | None = None,
    output: Path | None = None,
    static: Path | None = None,
    *,
    token: str,
    origins: list[str] | None = None,
    on_quit=None,
    docs: bool = False,
):
    """Use TheInformant's folder as the working directory: its .env, output/, cache and property
    data are all relative to it, exactly as when its own CLI runs."""
    home = home or informant_home()
    os.chdir(home)
    load_dotenv(home / ".env", override=False)
    out = output or Path(os.environ.get("INFORMANT_OUTPUT_DIR") or "output")
    return create_app(
        out.resolve(),
        token=token,
        origins=origins or parse_origins(os.environ.get(ORIGIN_ENV)),
        static_dir=static or default_static_dir(),
        warm=True,
        on_quit=on_quit,
        docs=docs,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description="TheInformant local API (hub backend contract).")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument(
        "--home",
        type=Path,
        help="TheInformant project folder (default: INFORMANT_HOME or the installed package's folder)",
    )
    ap.add_argument("--output", type=Path, help="profiles folder (default: <home>/output)")
    ap.add_argument("--static", type=Path, help="built UI folder to serve (default: ui/dist)")
    ap.add_argument(
        "--dev", action="store_true", help=f"allow the Vite dev server ({DEV_UI}) and expose /docs"
    )
    args = ap.parse_args()

    token = os.environ.get(TOKEN_ENV) or secrets.token_urlsafe(24)
    origins = parse_origins(os.environ.get(ORIGIN_ENV)) + ([DEV_UI] if args.dev else [])
    app = build(args.home, args.output, args.static, token=token, origins=origins, docs=args.dev)
    if not os.environ.get(TOKEN_ENV):
        # The fragment (#...) is never sent to a server; the UI reads the token from it once.
        ui = DEV_UI if args.dev else f"http://127.0.0.1:{args.port}"
        print(f"Session token generated. Open the UI with:\n  {ui}/#token={token}\n", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="info")


if __name__ == "__main__":
    main()
