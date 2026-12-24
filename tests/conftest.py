"""Shared fixtures: two saved profiles in a temp folder, and an API client with a fake lookup."""

from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from informant.errors import NotFoundError
from informant.progress import emit
from informant.questions import Option, Question, put
from informant.schema import CompanyProfile, Identity, Ownership, ParentCompany
from informant.storage import save_profile

from informant_gui.api.app import create_app

TOKEN = "test-session-token-0123456789"
AUTH = {"X-Hub-Token": TOKEN}
LOOPBACK = "http://127.0.0.1"


def make_profile(number: str, name: str, parent: tuple[str, str] | None = None) -> CompanyProfile:
    p = CompanyProfile(query=number, identity=Identity(name=name, company_number=number, status="active"))
    if parent:
        p.ownership = Ownership(
            parents=[ParentCompany(level=1, name=parent[1], company_number=parent[0], is_ultimate=True)]
        )
    return p


def fake_runner(query, options, progress, ask=None):
    emit(progress, "resolve", "started", f"Finding {query}")
    if query == "missing":
        raise NotFoundError("No company matches 'missing'")
    if query == "which":
        question = Question("company", "Which one?", options=[Option("1", "One"), Option("2", "Two")])
        answers = [put(ask, question), put(ask, Question("website", "What is its website?"))]
        return {"company_number": "00000003", "name": "GAMMA", "answers": answers}
    emit(progress, "resolve", "done")
    return {"company_number": "00000003", "name": "GAMMA", "options": options}


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setenv("INFORMANT_HISTORY", "off")
    out = tmp_path / "output"
    save_profile(make_profile("00000001", "ALPHA HOLDINGS LIMITED"), out_dir=out)
    save_profile(
        make_profile("00000002", "BETA TRADING LIMITED", parent=("00000001", "ALPHA HOLDINGS LIMITED")),
        out_dir=out,
    )
    return out


@pytest.fixture
def client(folder):
    with TestClient(create_app(folder, runner=fake_runner, token=TOKEN), base_url=LOOPBACK) as c:
        yield c


def wait_for(client, job_id):
    for _ in range(200):
        job = client.get(f"/api/lookups/{job_id}", headers=AUTH).json()
        if job["status"] in ("done", "failed"):
            return job
        time.sleep(0.02)
    raise AssertionError("job did not finish")
