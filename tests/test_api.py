"""The API's behaviour: companies, graph, jobs, readiness and the desktop quit hook."""

from __future__ import annotations

import json
import os
import threading
import time

from conftest import AUTH, LOOPBACK, TOKEN, fake_runner, make_profile, wait_for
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

    monkeypatch.setenv("HUB_CLAUDE_MODEL", "claude-opus-5-6")
    monkeypatch.delenv("INFORMANT_MODEL", raising=False)
    with llm_override({"backend": "claude_code", "model": "claude-haiku-5-5"}):
        assert current_model() == ("claude_code", "claude-haiku-5-5")
    assert os.environ["HUB_CLAUDE_MODEL"] == "claude-opus-5-6" and "INFORMANT_MODEL" not in os.environ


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


# --- questions while a lookup runs ------------------------------------------------------------


def wait_question(client, job_id, question_id):
    for _ in range(200):
        job = client.get(f"/api/lookups/{job_id}", headers=AUTH).json()
        if job["question"] and job["question"]["id"] == question_id:
            return job
        time.sleep(0.02)
    raise AssertionError("never asked")


def reply(client, job_id, question_id, answer):
    body = {"question_id": question_id, "answer": answer}
    return client.post(f"/api/lookups/{job_id}/answer", json=body, headers=AUTH)


def test_a_lookup_waits_for_answers(client):
    job_id = client.post("/api/lookups", json={"query": "which"}, headers=AUTH).json()["id"]
    waiting = wait_question(client, job_id, "company")
    assert waiting["status"] == "running" and waiting["question"]["options"][1]["label"] == "Two"
    assert reply(client, job_id, "website", "x").status_code == 409  # not what it's waiting for
    assert reply(client, job_id, "company", "2").status_code == 200
    wait_question(client, job_id, "website")
    assert reply(client, job_id, "website", None).status_code == 200  # skipped
    done = wait_for(client, job_id)
    assert done["result"]["answers"] == ["2", None] and done["question"] is None
    assert [e["status"] for e in done["events"] if e["stage"] == "question"] == [
        "started",
        "done",
        "started",
        "skipped",
    ]
    assert reply(client, job_id, "website", "late").status_code == 409


def test_nobody_there_is_asked_only_once(client, monkeypatch):
    monkeypatch.setattr("informant_gui.api.services.jobs.ANSWER_WAIT", 0.05)
    job_id = client.post("/api/lookups", json={"query": "which"}, headers=AUTH).json()["id"]
    done = wait_for(client, job_id)
    assert done["result"]["answers"] == [None, None]
    assert sum(e["stage"] == "question" and e["status"] == "started" for e in done["events"]) == 1


def test_asking_can_be_switched_off(client):
    job = client.post("/api/lookups", json={"query": "which", "options": {"ask": False}}, headers=AUTH)
    assert wait_for(client, job.json()["id"])["result"]["answers"] == [None, None]


def test_closing_the_app_ends_the_wait(folder):
    with TestClient(create_app(folder, runner=fake_runner, token=TOKEN), base_url=LOOPBACK) as c:
        job_id = c.post("/api/lookups", json={"query": "which"}, headers=AUTH).json()["id"]
        wait_question(c, job_id, "company")
    # leaving the block shuts the app down: this would hang for five minutes otherwise


def test_an_open_question_is_answered_into_the_saved_file(client, folder):
    from informant.schema import OpenQuestion
    from informant.storage import save_profile

    p = make_profile("00000001", "ALPHA HOLDINGS LIMITED")
    p.open_questions = [OpenQuestion(id="detail-a", question="Own or lease?", options=["Own", "Lease"])]
    save_profile(p, out_dir=folder)

    def send(answer, qid="detail-a", number="00000001"):
        body = {"question_id": qid, "answer": answer}
        return client.post(f"/api/companies/{number}/answers", json=body, headers=AUTH).status_code

    assert send(" ") == 422 and send("Own", qid="detail-z") == 404 and send("Own", number="00000077") == 404
    assert send("Own") == 200
    saved = client.get("/api/companies/00000001", headers=AUTH).json()["profile"]
    assert saved["open_questions"] == [] and saved["answers"][0]["answer"] == "Own"
    assert send("Lease") == 404


# --- models -----------------------------------------------------------------------------------


def test_check_for_new_models(client, monkeypatch, tmp_path):
    from informant.llm.catalogue import ModelCheck

    monkeypatch.setenv("INFORMANT_DATA_DIR", str(tmp_path))
    monkeypatch.setattr("informant.llm.models.list_ollama_models", lambda http=None: [])
    seen = []

    def fake_check(known):
        seen.extend(known)
        return ModelCheck(
            checked_at="2026-12-24T10:00:00Z", claude_code=["claude-opus-6"], new=["claude-opus-6"]
        )

    monkeypatch.setattr("informant.llm.catalogue.check_models", fake_check)
    assert client.post("/api/models/check").status_code == 401
    body = client.post("/api/models/check", headers=AUTH).json()
    assert body["check"]["new"] == ["claude-opus-6"] and "claude-opus-5-6" in seen
    assert body["models"][0]["backend"] == "claude_code"


def test_a_rejected_api_key_isnt_offered(client, monkeypatch, tmp_path):
    from informant.llm.backends import claude

    monkeypatch.setenv("INFORMANT_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret-value")
    monkeypatch.setattr(claude, "_key_works", {})
    monkeypatch.setattr("informant.llm.models.list_ollama_models", lambda http=None: [])
    monkeypatch.setattr("informant.llm.backends.claude_code.find_cli", lambda: "claude")

    def refuse(client=None):
        claude._note_key(False)
        return "rejected", []

    monkeypatch.setattr(claude, "list_models", refuse)
    r = client.get("/api/status?backend=claude&model=claude-opus-5-6", headers=AUTH)
    assert r.json()["llm"]["ready"] is False and "Claude Code instead" in r.json()["llm"]["problem"]
    assert "sk-secret" not in r.text
    models = client.get("/api/models", headers=AUTH).json()["models"]
    assert not any(m["available"] for m in models if m["backend"] == "claude")
    assert all(m["available"] for m in models if m["backend"] == "claude_code")
