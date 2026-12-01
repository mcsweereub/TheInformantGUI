"""The relationship graph (whole, or the neighbourhood of one organisation)."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from ..deps import Services, services
from ..errors import not_found
from ..services.graph import ego_subgraph

router = APIRouter()
Svc = Annotated[Services, Depends(services)]


@router.get("/api/graph")
def graph(
    svc: Svc,
    focus: Annotated[str | None, Query(max_length=300)] = None,
    hops: Annotated[int, Query(ge=1, le=4)] = 2,
) -> dict[str, Any]:
    g = svc.graphs.get()
    if focus is None:
        return g.model_dump(mode="json")
    if g.node(focus) is None:
        raise not_found("No such organisation in the graph")
    return ego_subgraph(g, focus, hops)
