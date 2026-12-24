"""Security properties of the API and the hub contract."""

from __future__ import annotations

import json
import threading

import pytest
from conftest import AUTH, LOOPBACK, TOKEN, fake_runner
from fastapi.testclient import TestClient

from informant_gui.api.app import create_app
from informant_gui.api.services import jobs as jobs_module
from informant_gui.api.services.profiles import NotFound, Profiles
from informant_gui.hub import HubGuard, parse_origins

# --- token & host ------------------------------------------------------------------------------


def test_health_is_open_and_everything_else_needs_the_token(client):
    assert client.get("/health").json()["app"] == "informant"
    assert client.get("/api/companies").status_code == 401
    wrong = {"X-Hub-Token": "wrong-token-but-long-enough"}
    assert client.get("/api/companies", headers=wrong).status_code == 401
    assert client.get("/api/companies", headers=AUTH).status_code == 200


def test_token_in_the_url_is_not_accepted(client):
    assert client.get("/api/companies", params={"token": TOKEN}).status_code == 401


def test_a_token_is_mandatory_and_must_be_long():
    with pytest.raises(ValueError):
        HubGuard(lambda *a: None, "")
    with pytest.raises(ValueError):
        HubGuard(lambda *a: None, "short")


def test_non_loopback_host_is_refused(folder):
    with TestClient(create_app(folder, token=TOKEN), base_url="http://evil.example") as c:
        assert c.get("/health").status_code == 421


# --- headers, CORS, docs -----------------------------------------------------------------------


def test_security_headers_on_every_response(client):
    for r in (
        client.get("/health"),
        client.get("/api/companies", headers=AUTH),
        client.get("/api/companies"),
    ):
        csp = r.headers["content-security-policy"]
        assert "default-src 'self'" in csp and "script-src 'self'" in csp and "object-src 'none'" in csp
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["referrer-policy"] == "no-referrer"
    assert client.get("/api/companies", headers=AUTH).headers["cache-control"] == "no-store"
    # Pages are checked before they are reused, so a new build shows at once.
    assert client.get("/health").headers["cache-control"] == "no-cache"


def test_cors_only_for_declared_origins(folder):
    hub = "http://127.0.0.1:5199"
    pre = {"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-hub-token"}
    with TestClient(create_app(folder, token=TOKEN, origins=[hub]), base_url=LOOPBACK) as c:
        ok = c.options("/api/companies", headers=pre | {"Origin": hub})
        assert ok.headers.get("access-control-allow-origin") == hub
        other = c.options("/api/companies", headers=pre | {"Origin": "http://localhost:5173"})
        assert "access-control-allow-origin" not in other.headers
        assert hub in c.get("/health").headers["content-security-policy"]  # may frame / call
    # None declared: same origin only.
    with TestClient(create_app(folder, token=TOKEN), base_url=LOOPBACK) as c:
        r = c.options("/api/companies", headers=pre | {"Origin": hub})
        assert "access-control-allow-origin" not in r.headers


def test_parse_origins_accepts_loopback_http_only():
    assert parse_origins(
        "http://localhost:5173, https://127.0.0.1:9000/,http://evil.example,ftp://localhost,javascript:alert(1)"
    ) == ["http://localhost:5173", "https://127.0.0.1:9000"]


def test_api_docs_are_off_by_default(client, folder):
    assert client.get("/docs", headers=AUTH).status_code == 404
    assert client.get("/openapi.json", headers=AUTH).status_code == 404
    with TestClient(create_app(folder, token=TOKEN, docs=True), base_url=LOOPBACK) as c:
        assert c.get("/openapi.json", headers=AUTH).status_code == 200


# --- input validation --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "options",
    [
        {"out_file": "C:/x"},  # unknown field
        {"max_pages": 10_000},
        {"max_pages": "lots"},
        {"registry": "everything"},
        {"website": "javascript:alert(1)"},
        {"website": "file:///C:/Windows"},
        {"skip": ["property; rm -rf /"]},
        {"model": {"backend": "gpt", "model": "x"}},
        {"model": {"backend": "ollama", "model": "qwen3:4b\nINFORMANT_LLM=claude"}},
    ],
)
def test_bad_lookup_options_are_refused(client, options):
    r = client.post("/api/lookups", json={"query": "x", "options": options}, headers=AUTH)
    assert r.status_code == 422


def test_bad_path_parameters_are_refused(client):
    assert client.get("/api/companies/..%2F..%2Fsecrets", headers=AUTH).status_code in (404, 422)
    assert client.get("/api/companies/00000001;rm", headers=AUTH).status_code == 422
    assert client.get("/api/lookups/not-a-job-id", headers=AUTH).status_code == 422
    assert client.get("/api/graph", params={"hops": 99}, headers=AUTH).status_code == 422
    r = client.post("/api/companies/00000001/insights", json={"options": {"web": True}}, headers=AUTH)
    assert r.status_code == 422


def test_the_job_queue_is_capped(folder, monkeypatch):
    monkeypatch.setattr(jobs_module, "MAX_PENDING", 2)
    gate = threading.Event()

    def slow(query, options, progress, ask=None):
        gate.wait(5)
        return {}

    with TestClient(create_app(folder, runner=slow, token=TOKEN), base_url=LOOPBACK) as c:
        codes = [c.post("/api/lookups", json={"query": f"q{i}"}, headers=AUTH).status_code for i in range(3)]
        gate.set()
    assert codes == [202, 202, 429]


# --- files ---------------------------------------------------------------------------------------


def test_profiles_never_leave_the_output_folder(folder, tmp_path):
    (tmp_path / "secret.json").write_text("{}")
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    index["companies"].append({"company_number": "66666666", "file": "../secret.json"})
    (folder / "index.json").write_text(json.dumps(index), encoding="utf-8")
    with pytest.raises(NotFound):
        Profiles(folder).path("66666666")
    with TestClient(create_app(folder, runner=fake_runner, token=TOKEN), base_url=LOOPBACK) as c:
        assert c.get("/api/companies/66666666/raw", headers=AUTH).status_code == 404


# --- desktop -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "port"),
    [(None, 47615), ("", 47615), ("48000", 48000), ("abc", 47615), ("80", 47615), ("70000", 47615)],
)
def test_desktop_port_falls_back_when_the_setting_is_unusable(monkeypatch, value, port):
    from informant_gui.desktop.window import desktop_port

    if value is None:
        monkeypatch.delenv("INFORMANT_GUI_PORT", raising=False)
    else:
        monkeypatch.setenv("INFORMANT_GUI_PORT", value)
    assert desktop_port() == port
