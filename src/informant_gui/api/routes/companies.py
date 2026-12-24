"""Saved company profiles: list, read, raw JSON, history and changes, property map, Explorer,
and insights jobs."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from informant.schema import SCHEMA_VERSION
from informant.storage import (
    compare_snapshots,
    history_summary,
    list_snapshots,
    load_saved_profile,
    save_answer,
)

from ..deps import Services, services
from ..errors import api_error, not_found
from ..models import Answer, CompanyNumber, InsightsRequest, SnapshotId
from ..services.geo import property_places
from ..services.issues import data_issues
from ..services.jobs import QueueFull
from ..services.profiles import NotFound, reveal, unreadable_sections

router = APIRouter(prefix="/api/companies")
Svc = Annotated[Services, Depends(services)]


@router.get("")
def companies(svc: Svc, q: Annotated[str | None, Query(max_length=200)] = None) -> dict[str, Any]:
    entries = svc.profiles.search(q)
    return {
        "companies": entries,
        "count": len(entries),
        "current_schema": SCHEMA_VERSION,
        "output_dir": str(svc.output_dir),
    }


@router.get("/{number}")
def company(svc: Svc, number: CompanyNumber) -> dict[str, Any]:
    found = load_saved_profile(svc.output_dir, number)
    if found is None:
        raise not_found(f"No saved profile for {number}")
    profile, path = found
    dumped = profile.model_dump(mode="json")
    unreadable = unreadable_sections(path, dumped)
    return {
        "file": path.name,
        "path": str(path.resolve()),
        "output_dir": str(svc.output_dir),
        "history": history_summary(svc.output_dir, number),
        "current_schema": SCHEMA_VERSION,
        "unreadable_sections": unreadable,
        "profile": dumped,
        "issues": data_issues(dumped, current_schema=SCHEMA_VERSION, unreadable=unreadable),
    }


@router.get("/{number}/raw")
def company_raw(svc: Svc, number: CompanyNumber) -> dict[str, Any]:
    """The saved file exactly as written (older schemas included), not the re-validated profile."""
    try:
        path, data = svc.profiles.raw(number)
    except NotFound as e:
        raise not_found(str(e)) from e
    except (OSError, ValueError) as e:
        raise api_error(500, "unreadable", f"The saved file couldn't be read: {type(e).__name__}") from e
    return {"file": path.name, "path": str(path), "bytes": path.stat().st_size, "json": data}


@router.get("/{number}/history")
def history(svc: Svc, number: CompanyNumber) -> dict[str, Any]:
    """The dated copies kept of each lookup, oldest first (ids are UTC timestamps)."""
    snaps = list_snapshots(svc.output_dir, number)
    return {"lookups": [{"id": s.stem, "at": _stamp_time(s.stem).isoformat()} for s in snaps]}


@router.get("/{number}/changes")
def changes(
    svc: Svc, number: CompanyNumber, since: Annotated[SnapshotId | None, Query()] = None
) -> dict[str, Any]:
    """What changed from an earlier lookup (default: the one before the latest) to the latest."""
    comparison = compare_snapshots(svc.output_dir, number, since=_stamp_time(since) if since else None)
    return {"changes": comparison.model_dump(mode="json") if comparison else None}


def _stamp_time(stamp: str) -> datetime:
    return datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)


@router.get("/{number}/places")
def places(svc: Svc, number: CompanyNumber) -> dict[str, Any]:
    """The company's land titles placed on a map by postcode (geocoded by postcodes.io)."""
    found = load_saved_profile(svc.output_dir, number)
    if found is None:
        raise not_found(f"No saved profile for {number}")
    return property_places(found[0].model_dump(mode="json"), svc.geocoder)


@router.post("/{number}/reveal", status_code=202)
def reveal_company(svc: Svc, number: CompanyNumber) -> dict[str, Any]:
    """Show the saved file in Windows Explorer (local desktop action)."""
    try:
        reveal(svc.profiles.path(number), select=True)
    except NotFound as e:
        raise not_found(str(e)) from e
    except OSError as e:
        raise api_error(501, "unsupported", str(e)) from e
    return {"ok": True}


@router.post("/{number}/answers")
def answer_open_question(svc: Svc, number: CompanyNumber, req: Answer) -> dict[str, Any]:
    """Answer a question an earlier lookup left open; saved into the company's file."""
    answer = " ".join((req.answer or "").split())
    if not answer:
        raise api_error(422, "empty", "Type an answer first")
    try:
        svc.profiles.path(number)
        save_answer(svc.output_dir, number, req.question_id, answer)
    except (NotFound, FileNotFoundError) as e:
        raise not_found(str(e)) from e
    except KeyError as e:
        raise not_found("That question isn't open any more") from e
    return {"ok": True}


@router.post("/{number}/insights", status_code=202)
def start_insights(svc: Svc, number: CompanyNumber, req: InsightsRequest) -> dict[str, Any]:
    """Write insights on the saved profile with the LLM (queued like a lookup)."""
    try:
        svc.profiles.path(number)
        return svc.jobs.submit(number, req.options.model_dump(exclude_none=True), kind="insights").summary()
    except NotFound as e:
        raise not_found(str(e)) from e
    except QueueFull as e:
        raise api_error(429, "queue_full", str(e)) from e
    except ValueError as e:
        raise api_error(422, "bad_options", str(e)) from e
