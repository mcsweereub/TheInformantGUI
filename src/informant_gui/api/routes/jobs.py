"""Background jobs: start a lookup, list jobs, read one, and stream its progress."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from ..deps import Services, services
from ..errors import api_error, not_found
from ..models import Answer, JobId, LookupRequest
from ..services.jobs import NoQuestion, QueueFull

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


@router.post("/{job_id}/answer")
def answer_question(svc: Svc, job_id: JobId, req: Answer) -> dict[str, Any]:
    """Answer (or skip) the question a running lookup is waiting on."""
    job = svc.jobs.get(job_id)
    if job is None:
        raise not_found("No such job")
    try:
        svc.jobs.answer(job, req.question_id, (req.answer or "").strip() or None)
    except NoQuestion as e:
        raise api_error(409, "not_waiting", str(e)) from e
    return job.summary()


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
                if ev["stage"] == "question" and ev["status"] == "started":
                    # only while it's still open: a replay mustn't ask it again
                    waiting = (
                        job.question if job.question and job.question["id"] == ev["data"]["id"] else None
                    )
                    ev = ev | {"data": {"question": waiting}}
                yield f"data: {json.dumps(ev, ensure_ascii=False, default=str)}\n\n"
            sent += len(new)
            if finished and not new:
                yield f"event: end\ndata: {json.dumps(job.summary(), default=str)}\n\n"
                return
            if not new:
                yield ": keep-alive\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})
