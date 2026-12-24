"""Background jobs (lookups and insights): one at a time (the LLM runs on the CPU), progress
kept per job."""

from __future__ import annotations

import os
import re
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from informant.errors import InformantError
from informant.progress import ProgressEvent, emit
from informant.questions import AskFn, Question

from .issues import data_issues

# Options the GUI may pass through to research_company (everything else is refused).
LOOKUP_OPTIONS = {
    "website",
    "web",
    "llm",
    "max_pages",
    "registry",
    "news",
    "wikipedia",
    "pdf_accounts",
    "web_search",
    "refresh",
    "skip",
    "llm_strategy",
    "model",
    "ask",
}
KIND_OPTIONS = {"lookup": LOOKUP_OPTIONS, "insights": {"model"}}
BACKENDS = ("claude_code", "claude", "ollama")
MODEL_NAME = re.compile(r"^[A-Za-z0-9._:/-]{1,100}$")  # e.g. qwen3:4b, claude-haiku-5-5
MAX_PENDING = 20  # queued + running jobs; more is refused (429)
ANSWER_WAIT = 300.0  # seconds a lookup waits for an answer before carrying on without one
MAX_HISTORY = 100  # finished jobs kept in memory


class QueueFull(RuntimeError):
    pass


class NoQuestion(LookupError):
    """The job isn't waiting for this answer (already answered, skipped or timed out)."""


def check_model(model: object) -> dict[str, str] | None:
    """The `model` lookup option: {"backend": "claude_code"|"claude"|"ollama", "model": "<name>"} or absent."""
    if model is None:
        return None
    if (
        not isinstance(model, dict)
        or model.get("backend") not in BACKENDS
        or not isinstance(model.get("model"), str)
        or not MODEL_NAME.match(model["model"].strip())
    ):
        raise ValueError("model must be {backend: claude_code|claude|ollama, model: <name>}")
    return {"backend": model["backend"], "model": model["model"].strip()}


@contextmanager
def llm_override(model: dict[str, str] | None) -> Iterator[None]:
    """Use this model for one lookup. TheInformant reads INFORMANT_LLM / INFORMANT_MODEL /
    OLLAMA_MODEL whenever it needs the LLM, and lookups run one at a time, so setting them
    for the job's duration (then restoring) is enough."""
    if model is None:
        yield
        return
    var = "OLLAMA_MODEL" if model["backend"] == "ollama" else "INFORMANT_MODEL"
    # HUB_CLAUDE_MODEL (the model MyHub gave this module) is only the default: a model picked for
    # this lookup wins, so it's set aside for the job too.
    saved = {k: os.environ.get(k) for k in ("INFORMANT_LLM", var, "HUB_CLAUDE_MODEL")}
    os.environ.pop("HUB_CLAUDE_MODEL", None)
    os.environ["INFORMANT_LLM"], os.environ[var] = model["backend"], model["model"]
    try:
        yield
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def _now() -> str:
    return datetime.now(UTC).isoformat()


@dataclass
class Job:
    id: str
    query: str
    options: dict[str, Any]
    kind: str = "lookup"  # lookup | insights
    status: str = "queued"  # queued, running, done, failed
    created_at: str = field(default_factory=_now)
    started_at: str | None = None
    finished_at: str | None = None
    events: list[dict[str, Any]] = field(default_factory=list)
    result: dict[str, Any] | None = None
    error: dict[str, Any] | None = None
    question: dict[str, Any] | None = None  # what it's waiting for the user to answer
    reply: tuple[str, str | None] | None = None  # (question id, answer), set by JobManager.answer

    def summary(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "query": self.query,
            "options": self.options,
            "status": self.status,
            "created_at": self.created_at,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "result": self.result,
            "error": self.error,
            "question": self.question,
            "last_event": self.events[-1] if self.events else None,
        }


# (query, options, progress, ask) -> result; `ask` is None when nothing should be asked.
Runner = Callable[[str, dict[str, Any], Callable[[ProgressEvent], None], AskFn | None], dict[str, Any]]


def informant_runner(output_dir: Path) -> Runner:
    """The real lookup: research, save, and report what changed (as the CLI's `lookup` does)."""

    def run(
        query: str,
        options: dict[str, Any],
        progress: Callable[[ProgressEvent], None],
        ask: AskFn | None = None,
    ) -> dict[str, Any]:
        from informant.pipeline import research_company
        from informant.storage import compare_snapshots, load_saved_profile, save_profile

        def load_previous(number: str):
            """The last saved profile, so earlier answers and insights carry over."""
            saved = load_saved_profile(output_dir, number) if output_dir.is_dir() else None
            return saved[0] if saved else None

        options = dict(options)
        with llm_override(check_model(options.pop("model", None))):
            result = research_company(
                query, progress=progress, ask=ask, load_previous=load_previous, **options
            )
        emit(progress, "save", "started", "Saving profile")
        path, _ = save_profile(result.profile, out_dir=output_dir)
        emit(progress, "save", "done", str(path), path=str(path))
        number = result.profile.identity.company_number
        comparison = compare_snapshots(path.parent, number) if number else None
        issues = data_issues(result.profile.model_dump(mode="json"))
        return {
            "company_number": number,
            "name": result.profile.identity.name,
            "matched_by": result.matched_by,
            "file": path.name,
            "changes": len(comparison.changes) if comparison else None,
            "issues": [i for i in issues if i["severity"] != "info"][:12],
            "errors": sum(1 for i in issues if i["severity"] == "error"),
            "warnings": sum(1 for i in issues if i["severity"] == "warning"),
        }

    return run


def insights_runner(output_dir: Path) -> Runner:
    """Insights on a saved profile (query = company number), written into its JSON file."""

    def run(
        number: str,
        options: dict[str, Any],
        progress: Callable[[ProgressEvent], None],
        ask: AskFn | None = None,
    ) -> dict[str, Any]:
        from informant.cache import LlmCache, cache_enabled
        from informant.errors import NotFoundError
        from informant.pipeline import generate_insights
        from informant.storage import load_saved_profile, save_insights

        found = load_saved_profile(output_dir, number)
        if found is None:
            raise NotFoundError(f"No saved profile for {number}")
        profile, _ = found
        with llm_override(check_model(options.get("model"))):
            insights = generate_insights(
                profile, llm_cache=LlmCache() if cache_enabled() else None, progress=progress
            )
        if not (insights.summary or insights.items):
            reason = insights.notes[-1] if insights.notes else "the model returned nothing usable"
            raise InformantError(f"Insights failed: {reason}. Any earlier insights were kept.")
        emit(progress, "save", "started", "Saving insights into the profile")
        path = save_insights(output_dir, number, insights)
        emit(progress, "save", "done", str(path), path=str(path))
        return {
            "company_number": number,
            "name": profile.identity.name,
            "insights": len(insights.items),
            "notes": insights.notes,
        }

    return run


class JobManager:
    def __init__(self, runners: Runner | dict[str, Runner], on_saved: Callable[[], None] | None = None):
        self._runners = runners if isinstance(runners, dict) else {"lookup": runners}
        self._on_saved = on_saved
        self._closing = False
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self.changed = threading.Condition(self._lock)
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="lookup")

    def submit(self, query: str, options: dict[str, Any], kind: str = "lookup") -> Job:
        if kind not in self._runners:
            raise ValueError(f"unknown job kind: {kind}")
        unknown = set(options) - KIND_OPTIONS.get(kind, set())
        if unknown:
            raise ValueError(f"unknown {kind} options: {', '.join(sorted(unknown))}")
        if "model" in options:
            options = options | {"model": check_model(options["model"])}
        job = Job(id=uuid.uuid4().hex[:12], query=query, options=options, kind=kind)
        with self._lock:
            if sum(1 for j in self._jobs.values() if j.status in ("queued", "running")) >= MAX_PENDING:
                raise QueueFull(f"{MAX_PENDING} jobs are already waiting; try again when some have finished")
            self._jobs[job.id] = job
            self._prune()
        self._pool.submit(self._run, job)
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def all(self) -> list[Job]:
        return sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)

    def events_since(self, job: Job, index: int, timeout: float) -> tuple[list[dict[str, Any]], bool]:
        """New events after `index` (waits up to `timeout`), and whether the job has finished."""
        with self.changed:
            if len(job.events) <= index and job.status in ("queued", "running"):
                self.changed.wait(timeout)
            return job.events[index:], job.status in ("done", "failed")

    def _prune(self) -> None:
        """Forget the oldest finished jobs beyond MAX_HISTORY (call with the lock held)."""
        done = sorted(
            (j for j in self._jobs.values() if j.status in ("done", "failed")), key=lambda j: j.created_at
        )
        for j in done[: max(0, len(done) - MAX_HISTORY)]:
            del self._jobs[j.id]

    def _record(self, job: Job, **changes: Any) -> None:
        with self.changed:
            for k, v in changes.items():
                setattr(job, k, v)
            self.changed.notify_all()

    def _run(self, job: Job) -> None:
        def progress(event: ProgressEvent) -> None:
            with self.changed:
                job.events.append(event.to_dict())
                self.changed.notify_all()

        options = dict(job.options)
        ask = self._asker(job, progress) if job.kind == "lookup" and options.pop("ask", True) else None
        self._record(job, status="running", started_at=_now())
        try:
            result = self._runners[job.kind](job.query, options, progress, ask)
        except InformantError as e:
            self._record(job, status="failed", finished_at=_now(), error={"code": e.code, "message": str(e)})
        except Exception as e:  # noqa: BLE001 - a GUI job must always finish with a status
            self._record(
                job,
                status="failed",
                finished_at=_now(),
                error={"code": "internal_error", "message": f"{type(e).__name__}: {e}"},
            )
        else:
            if self._on_saved:
                self._on_saved()
            self._record(job, status="done", finished_at=_now(), result=result)

    def _asker(self, job: Job, progress: Callable[[ProgressEvent], None]) -> AskFn:
        """Puts a lookup's questions to the page and waits for each answer. After one goes
        unanswered for ANSWER_WAIT nobody is there: the rest are left for later."""
        away = False

        def ask(question: Question) -> str | None:
            nonlocal away
            if away:
                return None
            with self.changed:
                job.question, job.reply = question.to_dict(), None
            emit(progress, "question", "started", question.text, id=question.id)
            deadline = time.monotonic() + ANSWER_WAIT
            with self.changed:
                while job.reply is None and not self._closing:
                    left = deadline - time.monotonic()
                    if left <= 0:
                        away = True
                        break
                    self.changed.wait(left)
                answer = job.reply[1] if job.reply else None
                job.question = job.reply = None
            emit(
                progress,
                "question",
                "done" if answer else "skipped",
                "Carrying on with your answer" if answer else "Carrying on without an answer",
                id=question.id,
            )
            return answer

        return ask

    def answer(self, job: Job, question_id: str, answer: str | None) -> None:
        """The user's reply to the question a job is waiting on (None = skip it)."""
        with self.changed:
            if job.question is None or job.question["id"] != question_id or job.reply is not None:
                raise NoQuestion("The lookup isn't waiting for that answer any more")
            job.reply = (question_id, answer)
            self.changed.notify_all()

    def shutdown(self) -> None:
        with self.changed:
            self._closing = True  # a lookup waiting for an answer stops waiting
            self.changed.notify_all()
        self._pool.shutdown(wait=False, cancel_futures=True)
