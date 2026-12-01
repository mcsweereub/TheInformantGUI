"""`informant-gui`: the standalone Windows app.

informant-gui up       start in the background and return to the prompt
informant-gui down     close it
informant-gui status   is it running?
informant-gui run      run attached to this terminal (closing the window stops it)
"""

from __future__ import annotations

import argparse

from . import instance


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="informant-gui", description="The Informant desktop app")
    sub = ap.add_subparsers(dest="command")
    for name, text in (
        ("run", "run attached to this terminal (default)"),
        ("up", "start in the background and return to the prompt"),
    ):
        p = sub.add_parser(name, help=text)
        p.add_argument(
            "--dev", metavar="URL", help="load the UI from a dev server (e.g. http://localhost:5173)"
        )
        p.add_argument("--debug", action="store_true", help="enable the webview dev tools")
        p.add_argument("--hidden", action="store_true", help=argparse.SUPPRESS)  # tests: no visible window
    sub.add_parser("down", help="close the running app")
    sub.add_parser("status", help="is it running?")
    args = ap.parse_args(argv)

    if args.command == "up":
        instance.up(args.dev, args.debug, args.hidden)
    elif args.command == "down":
        instance.down()
    elif args.command == "status":
        instance.status()
    else:
        from .window import run

        run(getattr(args, "dev", None), getattr(args, "debug", False), getattr(args, "hidden", False))
