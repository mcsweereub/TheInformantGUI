"""Installing the other programs from the page, with TheInformant's own checks faked."""

import threading
import time

from conftest import AUTH
from informant import components
from informant.components import Component


def test_install_runs_in_the_background_once(client, monkeypatch):
    state, starts, go = {"browser": "missing"}, [], threading.Event()

    def check():
        return [Component("browser", "Web browser", "reads websites", state["browser"])]

    def install_missing(on_start):
        starts.append(1)
        on_start(check()[0])
        go.wait(5)
        state["browser"] = "ok"
        return check(), {}

    monkeypatch.setattr(components, "check", check)
    monkeypatch.setattr(components, "install_missing", install_missing)
    assert client.get("/api/components").status_code == 401
    assert client.post("/api/components/install").status_code == 401
    assert client.get("/api/components", headers=AUTH).json()["components"][0]["state"] == "missing"

    for _ in range(2):
        r = client.post("/api/components/install", headers=AUTH)
        assert r.status_code == 202 and r.json()["busy"]
    go.set()
    body = finished(client)
    assert body["components"][0]["state"] == "ok" and body["installing"] is None and len(starts) == 1


def test_a_failed_install_is_explained_and_can_be_tried_again(client, monkeypatch):
    missing = Component("tesseract", "Tesseract", "reads scanned accounts", "missing")
    monkeypatch.setattr(components, "check", lambda: [missing])
    monkeypatch.setattr(
        components, "install_missing", lambda on_start: ([missing], {"tesseract": "declined"})
    )
    client.post("/api/components/install", headers=AUTH)
    assert finished(client)["components"][0]["error"] == "declined"

    def crash(on_start):
        raise RuntimeError

    monkeypatch.setattr(components, "install_missing", crash)
    client.post("/api/components/install", headers=AUTH)
    assert "RuntimeError" in finished(client)["components"][0]["error"]  # not stuck on "Installing"


def finished(client):
    for _ in range(200):
        body = client.get("/api/components", headers=AUTH).json()
        if not body["busy"]:
            return body
        time.sleep(0.02)
    raise AssertionError("still installing")
