"""Readers for fields of a v1 profile that may be missing or have the wrong type."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any


def objects(value: Any) -> list[Mapping[str, Any]]:
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, Mapping)]


def text(value: Any, default: str = "") -> str:
    return value if isinstance(value, str) else default


def nullable_text(value: Any) -> str | None:
    return value if isinstance(value, str) else None


def named(
    item: Mapping[str, Any], identifier_field: str, name_field: str = "label"
) -> dict[str, Any]:
    return {"id": text(item.get(identifier_field)), "name": text(item.get(name_field))}
