"""One error shape for every route: {"detail": {"code": ..., "message": ...}}."""

from __future__ import annotations

from fastapi import HTTPException


def api_error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, {"code": code, "message": message})


def not_found(message: str) -> HTTPException:
    return api_error(404, "not_found", message)
