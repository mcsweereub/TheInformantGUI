import time

from conftest import AUTH, TOKEN
from fastapi.testclient import TestClient
from informant.progress import emit

from informant_gui.api.app import create_app
from informant_gui.api.services.issues import classify, data_issues


def test_classify_notes():
    assert classify("LLM request failed (400): credit balance is too low") == "error"
    assert classify("GDELT answered 429, skipped") == "error"
    assert classify("no Wikidata entry with an official website for this company number") == "info"
    assert classify("robots.txt disallows this page, skipped") == "warning"
    assert classify("only the first 100 current certificates were read") == "warning"
    assert classify("1 of 8 pages came from the local cache") == "info"


def stadium_like():
    return {
        "schema_version": "0.16.0",
        "generated_at": "2026-11-30T19:34:44Z",
        "identity": {
            "name": "STADIUM SUPPORT SERVICES LIMITED",
            "website": "https://stadiumsupportservices.co.uk",
        },
        "website": {
            "url": "https://stadiumsupportservices.co.uk",
            "llm_model": None,
            "notes": [
                "LLM request failed (400): Error code: 400 - credit balance is too low to access the Anthropic API",
                "1 of 8 pages came from the local cache",
            ],
        },
        "web_mentions": {
            "items": [
                {
                    "title": "Stadium - Crunchbase Company Profile",
                    "url": "https://crunchbase.example",
                    "snippet": "swag",
                },
                {
                    "title": "Stadium Support Services wins contract",
                    "url": "https://trade.example",
                    "snippet": "",
                },
            ]
        },
    }


def test_data_issues_for_a_failed_llm_lookup():
    issues = data_issues(stadium_like(), current_schema="0.17.0", unreadable=["news"])
    titles = [i["title"] for i in issues]
    assert issues[0]["severity"] == "error"
    assert titles[0] == "LLM step failed: the Anthropic account has no credit left"
    assert any("1 of 2 web mentions" in t for t in titles)
    assert any(t.startswith("Saved by an older version") for t in titles)
    assert any("'news' section" in t for t in titles)
    assert not any(t == "The LLM didn't run for this lookup" for t in titles)  # the failure says it already
    assert [i["severity"] for i in issues] == sorted(
        (i["severity"] for i in issues), key=["error", "warning", "info"].index
    )


def test_insights_job_runs_through_the_queue(tmp_path, monkeypatch):
    monkeypatch.setenv("INFORMANT_HISTORY", "off")
    from informant.schema import CompanyProfile, Identity
    from informant.storage import save_profile

    save_profile(
        CompanyProfile(query="1", identity=Identity(name="ALPHA LIMITED", company_number="00000001")),
        out_dir=tmp_path,
    )

    def fake_insights(number, options, progress, ask=None):
        emit(progress, "insights", "started")
        emit(progress, "insights", "done")
        return {"company_number": number, "insights": 3, "options": options}

    app = create_app(tmp_path, runner=lambda *a: {}, insights=fake_insights, token=TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as c:
        job = c.post(
            "/api/companies/00000001/insights",
            json={"options": {"model": {"backend": "ollama", "model": "qwen3:4b"}}},
            headers=AUTH,
        ).json()
        assert job["kind"] == "insights"
        for _ in range(100):
            done = c.get(f"/api/lookups/{job['id']}", headers=AUTH).json()
            if done["status"] in ("done", "failed"):
                break
            time.sleep(0.02)
        assert done["status"] == "done" and done["result"]["insights"] == 3
        assert c.post("/api/companies/99999999/insights", json={}, headers=AUTH).status_code == 404
        bad = c.post("/api/companies/00000001/insights", json={"options": {"web": True}}, headers=AUTH)
        assert bad.status_code == 422
        body = c.get("/api/companies/00000001", headers=AUTH).json()
        assert isinstance(body["issues"], list)
