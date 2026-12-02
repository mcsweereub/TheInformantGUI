"""The shared services every route uses, built once per app and reached through the request."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from fastapi import Request

from .services.geo import Geocoder
from .services.graph import GraphCache
from .services.jobs import JobManager
from .services.llm import OllamaProbe
from .services.profiles import Profiles


@dataclass
class Services:
    output_dir: Path
    profiles: Profiles
    graphs: GraphCache
    ollama: OllamaProbe
    jobs: JobManager
    geocoder: Geocoder
    on_quit: Callable[[], None] | None = None


def services(request: Request) -> Services:
    return request.app.state.services
