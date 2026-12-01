"""The relationship graph, built from every saved profile and cached until one changes."""

from __future__ import annotations

import threading
from collections import deque
from pathlib import Path
from typing import Any

from informant.graph import Graph, build_graph


class GraphCache:
    """graph.build_graph reads every profile: keep the result until the index changes."""

    def __init__(self, folder: Path):
        self.folder = folder
        self._key: tuple | None = None
        self._graph: Graph | None = None
        self._lock = threading.Lock()

    def _stamp(self) -> tuple:
        index = self.folder / "index.json"
        return (index.stat().st_mtime_ns if index.exists() else 0,)

    def get(self) -> Graph:
        with self._lock:
            key = self._stamp()
            if self._graph is None or key != self._key:
                self._graph, self._key = build_graph(self.folder), key
            return self._graph

    def invalidate(self) -> None:
        with self._lock:
            self._graph = None


def ego_subgraph(graph: Graph, focus: str, hops: int) -> dict[str, Any]:
    """Nodes within `hops` edges of `focus` (either direction), and the edges between them."""
    adj: dict[str, set[str]] = {}
    for e in graph.edges:
        adj.setdefault(e.source, set()).add(e.target)
        adj.setdefault(e.target, set()).add(e.source)
    seen = {focus: 0}
    queue = deque([focus])
    while queue:
        node = queue.popleft()
        if seen[node] >= hops:
            continue
        for nxt in adj.get(node, ()):
            if nxt not in seen:
                seen[nxt] = seen[node] + 1
                queue.append(nxt)
    nodes = [n.model_dump(mode="json") | {"hop": seen[n.id]} for n in graph.nodes if n.id in seen]
    edges = [e.model_dump(mode="json") for e in graph.edges if e.source in seen and e.target in seen]
    return {"focus": focus, "hops": hops, "nodes": nodes, "edges": edges}
