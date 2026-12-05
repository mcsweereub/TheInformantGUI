"""The API's behaviour: companies, graph, jobs, readiness and the desktop quit hook."""

from __future__ import annotations

import json
import os
import threading

from conftest import AUTH, LOOPBACK, TOKEN, fake_runner, wait_for
from fastapi.testclient import TestClient

from informant_gui.api.app import create_app
from informant_gui.api.services.jobs import llm_override
from informant_gui.api.services.profiles import unreadable_sections


def test_companies_list_search_and_profile(client):
    data = client.get("/api/companies", headers=AUTH).json()
    assert {c["company_number"] for c in data["companies"]} == {"00000001", "00000002"}
    assert client.get("/api/companies", params={"q": "beta"}, headers=AUTH).json()["count"] == 1
    body = client.get("/api/companies/00000002", headers=AUTH).json()
    assert body["profile"]["identity"]["name"] == "BETA TRADING LIMITED"
    assert client.get("/api/companies/99999999", headers=AUTH).status_code == 404


def test_company_reports_path_and_raw_json(client):
    body = client.get("/api/companies/00000001", headers=AUTH).json()
    assert body["path"].endswith(body["file"]) and body["unreadable_sections"] == []
    raw = client.get("/api/companies/00000001/raw", headers=AUTH).json()
    assert raw["json"]["identity"]["name"] == "ALPHA HOLDINGS LIMITED" and raw["bytes"] > 0
    assert client.get("/api/companies/99999999/raw", headers=AUTH).status_code == 404


def test_unreadable_sections_lists_old_data_the_model_dropped(tmp_path):
    f = tmp_path / "p.json"
    f.write_text(
        json.dumps({"news": [{"title": "old list form"}], "products": [], "identity": {"name": "X"}})
    )
    dumped = {"news": {"items": [], "sources": []}, "products": [], "identity": {"name": "X"}}
    assert unreadable_sections(f, dumped) == ["news"]


def test_graph_and_ego_subgraph(client):
    g = client.get("/api/graph", headers=AUTH).json()
    assert any(e["type"] == "owns" and e["source"] == "ch:00000001" for e in g["edges"])
    ego = client.get("/api/graph", params={"focus": "ch:00000002", "hops": 1}, headers=AUTH).json()
    assert {n["id"] for n in ego["nodes"]} == {"ch:00000001", "ch:00000002"}
    assert client.get("/api/graph", params={"focus": "ch:nope"}, headers=AUTH).status_code == 404


def test_lookup_job_events_and_stream(client):
    job = client.post("/api/lookups", json={"query": "gamma", "options": {"llm": False}}, headers=AUTH).json()
    done = wait_for(client, job["id"])
    assert done["status"] == "done" and done["result"]["options"] == {"llm": False}
    assert [e["status"] for e in done["events"]] == ["started", "done"]
    stream = client.get(f"/api/lookups/{job['id']}/events", headers=AUTH).text
    assert stream.count('data: {"event": "progress"') == 2 and "event: end" in stream


def test_lookup_failure_is_reported(client):
    job = client.post("/api/lookups", json={"query": "missing"}, headers=AUTH).json()
    failed = wait_for(client, job["id"])
    assert failed["status"] == "failed" and failed["error"]["code"] == "not_found"


def test_lookup_model_option(client):
    ok = client.post(
        "/api/lookups",
        json={"query": "gamma", "options": {"model": {"backend": "ollama", "model": "qwen3:4b"}}},
        headers=AUTH,
    )
    assert ok.status_code == 202
    assert wait_for(client, ok.json()["id"])["result"]["options"]["model"] == {
        "backend": "ollama",
        "model": "qwen3:4b",
    }


def test_llm_override_sets_and_restores_env(monkeypatch):
    monkeypatch.setenv("INFORMANT_LLM", "auto")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    with llm_override({"backend": "ollama", "model": "gemma4:12b"}):
        assert os.environ["INFORMANT_LLM"] == "ollama" and os.environ["OLLAMA_MODEL"] == "gemma4:12b"
    assert os.environ["INFORMANT_LLM"] == "auto" and "OLLAMA_MODEL" not in os.environ


def test_llm_override_beats_the_hub_model(monkeypatch):
    from informant.llm.models import current_model

    monkeypatch.setenv("HUB_CLAUDE_MODEL", "claude-opus-5-5")
    monkeypatch.delenv("INFORMANT_MODEL", raising=False)
    with llm_override({"backend": "claude_code", "model": "claude-haiku-5-5"}):
        assert current_model() == ("claude_code", "claude-haiku-5-5")
    assert os.environ["HUB_CLAUDE_MODEL"] == "claude-opus-5-5" and "INFORMANT_MODEL" not in os.environ


def test_status_reports_readiness_without_secrets(client, monkeypatch):
    monkeypatch.setenv("COMPANIES_HOUSE_API_KEY", "secret-value")
    monkeypatch.setattr(
        "informant_gui.api.routes.system.llm_status", lambda *a: {"backend": "ollama", "ready": False}
    )
    body = client.get("/api/status", headers=AUTH).json()
    assert body["companies_house_key"] is True and body["llm"]["ready"] is False
    assert "secret-value" not in json.dumps(body)


def test_models_lists_claude_and_local(client, monkeypatch):
    from informant.llm.models import ModelOption

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(
        "informant.llm.models.list_ollama_models",
        lambda http=None: [ModelOption("ollama", "qwen3:4b", "free, local")],
    )
    monkeypatch.setattr("informant.llm.backends.claude_code.find_cli", lambda: "claude")
    body = client.get("/api/models", headers=AUTH).json()
    by_backend = {m["backend"]: m for m in body["models"]}
    assert by_backend["ollama"]["available"] and not by_backend["claude"]["available"]
    assert by_backend["claude_code"]["available"]  # your plan via Claude Code: no key needed
    assert body["models"][0]["backend"] == "claude_code"  # offered first
    assert body["ollama_running"] is True


def test_status_for_claude_code(client, monkeypatch):
    monkeypatch.setattr("informant.llm.backends.claude_code.find_cli", lambda: None)
    llm = client.get("/api/status?backend=claude_code&model=claude-haiku-5-5", headers=AUTH).json()["llm"]
    assert llm["ready"] is False and "Claude Code" in llm["problem"]


def test_quit_needs_token_and_calls_the_launcher(folder):
    called = threading.Event()
    with TestClient(
        create_app(folder, runner=fake_runner, token=TOKEN, on_quit=called.set), base_url=LOOPBACK
    ) as c:
        assert c.post("/api/quit").status_code == 401
        assert c.post("/api/quit", headers=AUTH).status_code == 202
    assert called.wait(2)


def test_quit_without_a_launcher_is_not_found(client):
    assert client.post("/api/quit", headers=AUTH).status_code == 404
