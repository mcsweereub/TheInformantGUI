from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from informant.errors import NotFoundError
from informant.progress import emit
from informant.schema import CompanyProfile, Identity, Ownership, ParentCompany
from informant.storage import save_profile

from informant_gui.api.app import create_app

TOKEN = "t0ken"
AUTH = {"X-Hub-Token": TOKEN}


def _profile(number: str, name: str, parent: tuple[str, str] | None = None) -> CompanyProfile:
    p = CompanyProfile(query=number, identity=Identity(name=name, company_number=number, status="active"))
    if parent:
        p.ownership = Ownership(parents=[ParentCompany(level=1, name=parent[1], company_number=parent[0],
                                                       is_ultimate=True)])
    return p


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setenv("INFORMANT_HISTORY", "off")
    out = tmp_path / "output"
    save_profile(_profile("00000001", "ALPHA HOLDINGS LIMITED"), out_dir=out)
    save_profile(_profile("00000002", "BETA TRADING LIMITED", parent=("00000001", "ALPHA HOLDINGS LIMITED")),
                 out_dir=out)
    return out


def fake_runner(query, options, progress):
    emit(progress, "resolve", "started", f"Finding {query}")
    if query == "missing":
        raise NotFoundError("No company matches 'missing'")
    emit(progress, "resolve", "done")
    return {"company_number": "00000003", "name": "GAMMA", "options": options}


@pytest.fixture
def client(folder):
    with TestClient(create_app(folder, runner=fake_runner, token=TOKEN), base_url="http://127.0.0.1") as c:
        yield c


def test_health_is_open_and_api_needs_token(client):
    assert client.get("/health").json()["app"] == "informant"
    assert client.get("/api/companies").status_code == 401
    assert client.get("/api/companies", headers={"X-Hub-Token": "wrong"}).status_code == 401
    assert client.get("/api/companies", params={"token": TOKEN}).status_code == 200


def test_non_loopback_host_is_refused(folder):
    with TestClient(create_app(folder, token=TOKEN), base_url="http://evil.example") as c:
        assert c.get("/health").status_code == 421


def test_companies_list_search_and_profile(client):
    data = client.get("/api/companies", headers=AUTH).json()
    assert {c["company_number"] for c in data["companies"]} == {"00000001", "00000002"}
    assert client.get("/api/companies", params={"q": "beta"}, headers=AUTH).json()["count"] == 1
    body = client.get("/api/companies/00000002", headers=AUTH).json()
    assert body["profile"]["identity"]["name"] == "BETA TRADING LIMITED"
    assert client.get("/api/companies/99999999", headers=AUTH).status_code == 404


def test_graph_and_ego_subgraph(client):
    g = client.get("/api/graph", headers=AUTH).json()
    assert any(e["type"] == "owns" and e["source"] == "ch:00000001" for e in g["edges"])
    ego = client.get("/api/graph", params={"focus": "ch:00000002", "hops": 1}, headers=AUTH).json()
    assert {n["id"] for n in ego["nodes"]} == {"ch:00000001", "ch:00000002"}
    assert client.get("/api/graph", params={"focus": "ch:nope"}, headers=AUTH).status_code == 404


def _wait(client, job_id):
    for _ in range(100):
        job = client.get(f"/api/lookups/{job_id}", headers=AUTH).json()
        if job["status"] in ("done", "failed"):
            return job
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def test_lookup_job_events_and_stream(client):
    job = client.post("/api/lookups", json={"query": "gamma", "options": {"llm": False}}, headers=AUTH).json()
    done = _wait(client, job["id"])
    assert done["status"] == "done" and done["result"]["options"] == {"llm": False}
    assert [e["status"] for e in done["events"]] == ["started", "done"]
    stream = client.get(f"/api/lookups/{job['id']}/events", params={"token": TOKEN}).text
    assert stream.count("data: {\"event\": \"progress\"") == 2 and "event: end" in stream


def test_lookup_failure_and_bad_options(client):
    job = client.post("/api/lookups", json={"query": "missing"}, headers=AUTH).json()
    failed = _wait(client, job["id"])
    assert failed["status"] == "failed" and failed["error"]["code"] == "not_found"
    bad = client.post("/api/lookups", json={"query": "x", "options": {"out_file": "C:/x"}}, headers=AUTH)
    assert bad.status_code == 422


def test_cors_allows_loopback_origins_only(client):
    pre = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET",
           "Access-Control-Request-Headers": "x-hub-token"}
    assert client.options("/api/companies", headers=pre).status_code == 200
    evil = client.options("/api/companies", headers=pre | {"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in evil.headers


def test_status_reports_readiness_without_secrets(client, monkeypatch):
    monkeypatch.setenv("COMPANIES_HOUSE_API_KEY", "secret-value")
    monkeypatch.setattr("informant_gui.api.app.llm_status", lambda *a: {"backend": "ollama", "ready": False})
    body = client.get("/api/status", headers=AUTH).json()
    assert body["companies_house_key"] is True and body["llm"]["ready"] is False
    assert "secret-value" not in str(body)


def test_lookup_model_option_is_validated(client):
    ok = client.post("/api/lookups", json={"query": "gamma", "options": {"model": {"backend": "ollama", "model": "qwen3:4b"}}},
                     headers=AUTH)
    assert ok.status_code == 202
    assert _wait(client, ok.json()["id"])["result"]["options"]["model"] == {"backend": "ollama", "model": "qwen3:4b"}
    bad = client.post("/api/lookups", json={"query": "x", "options": {"model": {"backend": "gpt", "model": "x"}}},
                      headers=AUTH)
    assert bad.status_code == 422


def test_llm_override_sets_and_restores_env(monkeypatch):
    import os

    from informant_gui.api.jobs import llm_override

    monkeypatch.setenv("INFORMANT_LLM", "auto")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with llm_override({"backend": "ollama", "model": "gemma4:12b"}):
        assert os.environ["INFORMANT_LLM"] == "ollama" and os.environ["OLLAMA_MODEL"] == "gemma4:12b"
    assert os.environ["INFORMANT_LLM"] == "auto" and "OLLAMA_MODEL" not in os.environ


def test_models_lists_claude_and_local(client, monkeypatch):
    from informant.llm.models import ModelOption

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr("informant.llm.models.list_ollama_models",
                        lambda http=None: [ModelOption("ollama", "qwen3:4b", "free, local")])
    body = client.get("/api/models", headers=AUTH).json()
    by_backend = {m["backend"]: m for m in body["models"]}
    assert by_backend["ollama"]["available"] and not by_backend["claude"]["available"]
    assert body["ollama_running"] is True


def test_quit_endpoint_needs_token_and_calls_launcher(folder):
    import threading

    called = threading.Event()
    app = create_app(folder, runner=fake_runner, token=TOKEN, on_quit=called.set)
    with TestClient(app, base_url="http://127.0.0.1") as c:
        assert c.post("/api/quit").status_code == 401
        assert c.post("/api/quit", headers=AUTH).status_code == 202
    assert called.wait(2)


def test_quit_endpoint_absent_without_launcher(client):
    assert client.post("/api/quit", headers=AUTH).status_code in (404, 405)


def test_company_reports_path_and_raw_json(client, folder):
    body = client.get("/api/companies/00000001", headers=AUTH).json()
    assert body["path"].endswith(body["file"]) and body["unreadable_sections"] == []
    raw = client.get("/api/companies/00000001/raw", headers=AUTH).json()
    assert raw["json"]["identity"]["name"] == "ALPHA HOLDINGS LIMITED" and raw["bytes"] > 0
    assert client.get("/api/companies/99999999/raw", headers=AUTH).status_code == 404


def test_unreadable_sections_lists_old_data_the_model_dropped(tmp_path):
    import json

    from informant_gui.api.app import unreadable_sections

    f = tmp_path / "p.json"
    f.write_text(json.dumps({"news": [{"title": "old list form"}], "products": [], "identity": {"name": "X"}}))
    dumped = {"news": {"items": [], "sources": []}, "products": [], "identity": {"name": "X"}}
    assert unreadable_sections(f, dumped) == ["news"]
