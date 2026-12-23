"""The shape of one finding about a profile."""

from __future__ import annotations

from typing import Any

Diagnostic = dict[str, Any]


def diagnostic(code: str, path: str, message: str) -> Diagnostic:
    return {"severity": "error", "code": code, "path": path, "message": message}
