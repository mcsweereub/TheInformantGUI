"""Postcode -> latitude/longitude, for the property map.

Uses postcodes.io (free, open data from the ONS; no key). Only well-formed UK postcodes are sent,
in batches of at most 100, to one fixed URL. Answers are cached on disk, so a postcode is looked
up once; failures are not cached, so the next visit retries.
"""

from __future__ import annotations

import json
import logging
import re
import threading
from collections.abc import Callable, Iterable
from pathlib import Path

import httpx

from ...config import cache_dir

log = logging.getLogger(__name__)

API = "https://api.postcodes.io/postcodes"
BATCH = 100
MAX_CACHE = 50_000
POSTCODE = re.compile(r"\b([A-Z]{1,2}[0-9][A-Z0-9]?) ?([0-9][A-Z]{2})\b")

LatLon = tuple[float, float]
Fetch = Callable[[list[str]], dict[str, LatLon | None]]


def normalise(value: str | None) -> str | None:
    """'st145jr' -> 'ST14 5JR'; None unless the whole value is one UK postcode."""
    if not value:
        return None
    m = POSTCODE.fullmatch(value.strip().upper())
    return f"{m[1]} {m[2]}" if m else None


def postcode_in(address: str | None) -> str | None:
    """The last postcode written in an address, e.g. '... Rocester, Uttoxeter (ST14 5JR)'."""
    found = POSTCODE.findall((address or "").upper())
    return f"{found[-1][0]} {found[-1][1]}" if found else None


def postcodes_io(batch: list[str]) -> dict[str, LatLon | None]:
    r = httpx.post(API, json={"postcodes": batch}, timeout=15)
    r.raise_for_status()
    out: dict[str, LatLon | None] = {}
    for row in r.json().get("result") or []:
        res = row.get("result") or {}
        lat, lon = res.get("latitude"), res.get("longitude")
        key = normalise(row.get("query"))
        if key:
            out[key] = (
                (float(lat), float(lon))
                if isinstance(lat, int | float) and isinstance(lon, int | float)
                else None
            )
    return out


class Geocoder:
    def __init__(self, cache_file: Path | None = None, fetch: Fetch = postcodes_io):
        self.cache_file = cache_file if cache_file is not None else cache_dir() / "postcodes.json"
        self.fetch = fetch
        self._lock = threading.Lock()
        self._cache: dict[str, LatLon | None] | None = None

    def locate(self, postcodes: Iterable[str]) -> tuple[dict[str, LatLon | None], str | None]:
        """Coordinates for each postcode (None if postcodes.io doesn't know it), and an error
        message if some couldn't be looked up right now."""
        wanted = sorted({p for p in postcodes if normalise(p) == p})
        with self._lock:
            cache = self._load()
            missing = [p for p in wanted if p not in cache]
            error = None
            for i in range(0, len(missing), BATCH):
                batch = missing[i : i + BATCH]
                try:
                    found = self.fetch(batch)
                except (httpx.HTTPError, ValueError) as e:
                    error = f"postcodes.io couldn't be reached ({type(e).__name__}); try again later"
                    log.warning("postcode lookup failed: %s", e)
                    break
                for p in batch:
                    cache[p] = found.get(p)
            if missing and error is None:
                self._save(cache)
            return {p: cache.get(p) for p in wanted}, error

    def _load(self) -> dict[str, LatLon | None]:
        if self._cache is None:
            self._cache = {}
            try:
                raw = json.loads(self.cache_file.read_text(encoding="utf-8"))
                for k, v in raw.items():
                    if normalise(k) == k and (
                        v is None
                        or (
                            isinstance(v, list) and len(v) == 2 and all(isinstance(x, float | int) for x in v)
                        )
                    ):
                        self._cache[k] = None if v is None else (float(v[0]), float(v[1]))
            except (OSError, ValueError, AttributeError):
                pass
        return self._cache

    def _save(self, cache: dict[str, LatLon | None]) -> None:
        if len(cache) > MAX_CACHE:  # keep the newest entries (dicts keep insertion order)
            for k in list(cache)[: len(cache) - MAX_CACHE]:
                del cache[k]
        try:
            self.cache_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.cache_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(cache, separators=(",", ":")), encoding="utf-8")
            tmp.replace(self.cache_file)
        except OSError as e:
            log.warning("couldn't save the postcode cache: %s", e)


def property_places(profile: dict, geocoder: Geocoder) -> dict:
    """The company's land titles with coordinates (from their postcodes), for the map."""
    items = (profile.get("property") or {}).get("items") or []
    rows = []
    for it in items:
        pc = normalise(it.get("postcode")) or postcode_in(it.get("address"))
        rows.append((it, pc))
    coords, error = geocoder.locate(pc for _, pc in rows if pc)
    points, unplaced = [], 0
    for it, pc in rows:
        ll = coords.get(pc) if pc else None
        if ll is None:
            unplaced += 1
            continue
        points.append(
            {
                "title_number": it.get("title_number"),
                "address": it.get("address"),
                "postcode": pc,
                "tenure": it.get("tenure"),
                "price_paid": it.get("price_paid"),
                "owner_since": it.get("owner_since"),
                "lat": ll[0],
                "lon": ll[1],
            }
        )
    return {"points": points, "titles": len(items), "unplaced": unplaced, "error": error}
