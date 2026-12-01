"""Background jobs: start a lookup, list jobs, read one, and stream its progress."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from ..deps import Services, services
from ..errors import api_error, not_found
from ..models import JobId, LookupRequest
from ..services.jobs import QueueFull

router = APIRouter(prefix="/api/lookups")
Svc = Annotated[Services, Depends(services)]


@router.post("", status_code=202)
def start_lookup(svc: Svc, req: LookupRequest) -> dict[str, Any]:
    try:
        return svc.jobs.submit(req.query.strip(), req.options.model_dump(exclude_none=True)).summary()
    except QueueFull as e:
        raise api_error(429, "queue_full", str(e)) from e
    except ValueError as e:
        raise api_error(422, "bad_options", str(e)) from e


@router.get("")
def list_jobs(svc: Svc) -> dict[str, Any]:
    return {"lookups": [j.summary() for j in svc.jobs.all()]}


@router.get("/{job_id}")
def get_job(svc: Svc, job_id: JobId) -> dict[str, Any]:
    job = svc.jobs.get(job_id)
    if job is None:
        raise not_found("No such job")
    return job.summary() | {"events": job.events}


@router.get("/{job_id}/events")
def job_events(svc: Svc, job_id: JobId) -> StreamingResponse:
    """Server-sent events: each progress event, then a final `end` event with the job. The client
    reads it with fetch() so the token travels in a header, never in the URL."""
    job = svc.jobs.get(job_id)
    if job is None:
        raise not_found("No such job")

    def stream():
        sent = 0
        while True:
            new, finished = svc.jobs.events_since(job, sent, timeout=15)
            for ev in new:
                yield f"data: {json.dumps(ev, ensure_ascii=False, default=str)}\n\n"
            sent += len(new)
            if finished and not new:
                yield f"event: end\ndata: {json.dumps(job.summary(), default=str)}\n\n"
                return
            if not new:
                yield ": keep-alive\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})
