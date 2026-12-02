"""Lookup history and changes, and the property map (postcode geocoding)."""

from __future__ import annotations

import time

import httpx
import pytest
from conftest import AUTH, LOOPBACK, TOKEN, make_profile
from fastapi.testclient import TestClient
from informant.schema import PropertyHoldings, PropertyTitle
from informant.storage import save_profile

from informant_gui.api.app import create_app
from informant_gui.api.services.geo import Geocoder, normalise, postcode_in


def test_postcodes_are_normalised_and_found_in_addresses():
    assert normalise("st145jr") == "ST14 5JR"
    assert normalise(" sw1a 1aa ") == "SW1A 1AA"
    assert normalise("not a postcode") is None
    assert normalise("ST14 5JR; DROP TABLE") is None
    assert postcode_in("Lakeside Works, Rocester, Uttoxeter (ST14 5JR)") == "ST14 5JR"
    assert postcode_in("Land at the back of 3 High Street") is None


def test_geocoder_caches_answers_but_not_failures(tmp_path):
    calls = []

    def fetch(batch):
        calls.append(batch)
        return {"ST14 5JR": (52.95, -1.86)}

    g = Geocoder(tmp_path / "pc.json", fetch=fetch)
    coords, err = g.locate(["ST14 5JR", "ZZ99 9ZZ", "bad"])
    assert err is None and coords == {"ST14 5JR": (52.95, -1.86), "ZZ99 9ZZ": None}
    assert calls == [["ST14 5JR", "ZZ99 9ZZ"]]  # only well-formed postcodes are sent
    g2 = Geocoder(tmp_path / "pc.json", fetch=fetch)  # a new instance reads the disk cache
    assert g2.locate(["ST14 5JR"])[0] == {"ST14 5JR": (52.95, -1.86)} and len(calls) == 1

    def down(batch):
        raise httpx.ConnectError("offline")

    g3 = Geocoder(tmp_path / "other.json", fetch=down)
    coords, err = g3.locate(["SW1A 1AA"])
    assert err and coords == {"SW1A 1AA": None}
    assert not (tmp_path / "other.json").exists()


def test_places_puts_titles_on_the_map(folder, tmp_path):
    p = make_profile("00000005", "LANDED LIMITED")
    p.property = PropertyHoldings(
        found=3,
        items=[
            PropertyTitle(title_number="SF1", tenure="Freehold", postcode="ST14 5JR", price_paid=1e6),
            PropertyTitle(title_number="SF2", tenure="Leasehold", address="Unit 2, Stoke (ST4 4EG)"),
            PropertyTitle(
                title_number="SF3", tenure="Freehold", address="Land on the north side of Mill Lane"
            ),
        ],
    )
    save_profile(p, out_dir=folder)
    geo = Geocoder(
        tmp_path / "pc.json", fetch=lambda b: {"ST14 5JR": (52.95, -1.86), "ST4 4EG": (53.0, -2.18)}
    )
    with TestClient(create_app(folder, token=TOKEN, geocoder=geo), base_url=LOOPBACK) as c:
        r = c.get("/api/companies/00000005/places", headers=AUTH).json()
        assert [x["title_number"] for x in r["points"]] == ["SF1", "SF2"]
        assert r["titles"] == 3 and r["unplaced"] == 1 and r["error"] is None
        assert c.get("/api/companies/00000001/places", headers=AUTH).json()["points"] == []
        assert c.get("/api/companies/99999999/places", headers=AUTH).status_code == 404


@pytest.fixture
def with_history(tmp_path, monkeypatch):
    monkeypatch.setenv("INFORMANT_HISTORY", "on")
    out = tmp_path / "hist"
    for name in ("FIRST NAME LIMITED", "SECOND NAME LIMITED", "THIRD NAME LIMITED"):
        save_profile(make_profile("00000009", name), out_dir=out)
        time.sleep(1.1)  # history files are named by the second
    return out


def test_history_and_changes_since_an_earlier_lookup(with_history):
    with TestClient(create_app(with_history, token=TOKEN), base_url=LOOPBACK) as c:
        lookups = c.get("/api/companies/00000009/history", headers=AUTH).json()["lookups"]
        assert len(lookups) == 3 and lookups[0]["id"] < lookups[-1]["id"]
        latest = c.get("/api/companies/00000009/changes", headers=AUTH).json()["changes"]
        assert "SECOND" in latest["changes"][0]["before"].upper()
        first = c.get("/api/companies/00000009/changes", params={"since": lookups[0]["id"]}, headers=AUTH)
        assert "FIRST" in first.json()["changes"]["changes"][0]["before"].upper()
        bad = c.get("/api/companies/00000009/changes", params={"since": "../../etc"}, headers=AUTH)
        assert bad.status_code == 422
