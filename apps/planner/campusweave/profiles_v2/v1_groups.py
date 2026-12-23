"""Turns v1 group blueprints, including their intersections, into scope constraints."""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from typing import Any

from .model import string_list
from .v1_fields import objects, text

_SCOPE_FIELDS = (
    "cohort_ids",
    "organization_ids",
    "location_ids",
    "platforms",
    "ownerships",
    "roles",
)


def group_constraints(item: Mapping[str, Any]) -> dict[str, list[str]]:
    dimension = text(item.get("primary_dimension"))
    values = string_list(item.get("values"))
    return {
        "cohort_ids": values if dimension in {"cohort", "persona"} else [],
        "organization_ids": [],
        "location_ids": values if dimension == "location" else [],
        "platforms": values if dimension == "platform" else [],
        "ownerships": values if dimension == "ownership" else [],
        "roles": values if dimension in {"role", "function"} else [],
    }


Resolved = tuple[dict[str, list[str]], list[str]]


def resolved_constraints(
    groups: Mapping[str, Mapping[str, Any]],
    identifier: str,
    memo: dict[str, Resolved] | None = None,
) -> Resolved:
    """Resolve a group's constraints, intersecting those of its boolean_intersection references.

    Returns the constraint lists and the fields whose intersection became empty.
    """
    return _resolve(groups, identifier, {} if memo is None else memo)


@dataclass
class _Frame:
    identifier: str
    references: Iterator[str]
    pending: dict[str, list[str] | None]
    cut: bool = False


def _resolve(
    groups: Mapping[str, Mapping[str, Any]],
    identifier: str,
    memo: dict[str, Resolved],
) -> Resolved:
    """Depth-first with an explicit stack, so long group chains cannot hit the recursion limit.

    A reference back to a group on the stack is cut; only results without a cut below them are memoized.
    """
    stack: list[_Frame] = []
    on_stack: set[str] = set()

    def enter(group_id: str) -> tuple[Resolved, bool] | None:
        if group_id in memo:
            return memo[group_id], False
        item = groups[group_id]
        own = group_constraints(item)
        if item.get("membership_authority") != "boolean_intersection":
            memo[group_id] = (own, [])
            return memo[group_id], False
        pending: dict[str, list[str] | None] = {
            field: own[field] if own[field] else None for field in _SCOPE_FIELDS
        }
        stack.append(_Frame(group_id, iter(string_list(item.get("referenced_group_ids"))), pending))
        on_stack.add(group_id)
        return None

    finished = enter(identifier)
    while stack:
        frame = stack[-1]
        if finished is not None:
            (referenced, referenced_empty), reference_cut = finished
            finished = None
            frame.cut = frame.cut or reference_cut
            for field in _SCOPE_FIELDS:
                current, values = frame.pending[field], referenced[field]
                if field in referenced_empty:
                    # Nobody is left in the referenced group, which is not the same as no constraint.
                    frame.pending[field] = []
                elif values:
                    frame.pending[field] = (
                        list(values) if current is None else [v for v in current if v in values]
                    )
        reference = next(frame.references, None)
        if reference is None:
            stack.pop()
            on_stack.discard(frame.identifier)
            resolved = {field: frame.pending[field] or [] for field in _SCOPE_FIELDS}
            emptied = [field for field in _SCOPE_FIELDS if frame.pending[field] == []]
            if not frame.cut:
                memo[frame.identifier] = (resolved, emptied)
            finished = (resolved, emptied), frame.cut
        elif reference not in groups:
            continue
        elif reference in on_stack:
            frame.cut = True
        else:
            finished = enter(reference)
    if finished is None:  # the loop always ends with the root frame finished
        raise RuntimeError(f"group {identifier!r} did not resolve")
    return finished[0]


def group_index(profile: Mapping[str, Any]) -> dict[str, Mapping[str, Any]]:
    index: dict[str, Mapping[str, Any]] = {}
    for item in objects(profile.get("group_blueprints")):
        index.setdefault(text(item.get("group_id")), item)
    return index
