"""Structural and semantic validation for editable profile-v2 documents."""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any

from ..private_artifacts import canonical_sha256
from .diagnostics import Diagnostic, diagnostic
from .model import (
    ARRAY_FIELDS,
    COLLECTIONS,
    NULLABLE_STRING_FIELDS,
    RECORD_FIELDS,
    ROOT_FIELDS,
    record_id,
    records,
    string_list,
)
from .rules import semantic_diagnostics

RESERVED_PROFILE_KEYS = {
    "api_key",
    "authority",
    "authority_id",
    "credential",
    "credentials",
    "host",
    "hostname",
    "password",
    "secret",
    "target",
    "target_id",
    "target_url",
    "tenant",
    "token",
    "url",
}
# ECMAScript `\s`, which the JSON schemas (`\S`) and the Node host use. Python's own str.strip() set differs:
# it treats U+001C-U+001F and U+0085 as whitespace but not U+FEFF.
_JS_WHITESPACE = "\t\n\v\f\r " + "".join(
    map(chr, (0xA0, 0x1680, *range(0x2000, 0x200B), 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF))
)


MAX_CYCLE_NAMES = 12
# The project store refuses more than this, so a longer profile would compile and then never be saved.
ROOT_TEXT_LIMITS = {"id": 256, "name": 160}
MAX_COLLECTION_ITEMS = 10_000


def _utf16_length(value: str) -> int:
    """The length JavaScript reports, which the store checks."""
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def _js_strip(value: str) -> str:
    return value.strip(_JS_WHITESPACE)


def _structural_diagnostics(profile: Any) -> list[Diagnostic]:
    if not isinstance(profile, Mapping):
        return [diagnostic("profile.type", "$", "profile must be an object")]
    diagnostics: list[Diagnostic] = []
    unknown = sorted(set(profile) - ROOT_FIELDS)
    for key in unknown:
        diagnostics.append(
            diagnostic("profile.unknown_field", f"$.{key}", "field is not part of profile v2")
        )
    if profile.get("schema_version") != 2:
        diagnostics.append(diagnostic("profile.schema_version", "$.schema_version", "must equal 2"))
    for field, limit in ROOT_TEXT_LIMITS.items():
        value = profile.get(field)
        _require_string(value, f"$.{field}", diagnostics)
        if isinstance(value, str) and _utf16_length(value) > limit:
            diagnostics.append(
                diagnostic(
                    "profile.too_long", f"$.{field}", f"must have at most {limit} characters"
                )
            )
    for collection in COLLECTIONS:
        raw = profile.get(collection)
        path = f"$.{collection}"
        if not isinstance(raw, list):
            diagnostics.append(diagnostic("profile.collection", path, "must be an array"))
            continue
        if len(raw) > MAX_COLLECTION_ITEMS:
            diagnostics.append(
                diagnostic(
                    "profile.too_many", path, f"must have at most {MAX_COLLECTION_ITEMS} records"
                )
            )
        for index, item in enumerate(raw):
            _validate_record(collection, item, f"{path}[{index}]", diagnostics)
    _reject_nonfinite(profile, "$", diagnostics)
    _reject_reserved_keys(profile, "$", diagnostics)
    return diagnostics


def _validate_record(collection: str, item: Any, path: str, diagnostics: list[Diagnostic]) -> None:
    if not isinstance(item, Mapping):
        diagnostics.append(diagnostic("record.type", path, "record must be an object"))
        return
    unknown = sorted(set(item) - RECORD_FIELDS[collection])
    for key in unknown:
        diagnostics.append(
            diagnostic("record.unknown_field", f"{path}.{key}", "field is not allowed")
        )
    for field in ("id", "name"):
        _require_string(item.get(field), f"{path}.{field}", diagnostics)
    for field in sorted(RECORD_FIELDS[collection] - {"id", "name"}):
        field_path = f"{path}.{field}"
        if field in ARRAY_FIELDS[collection]:
            _require_string_array(item.get(field), field_path, diagnostics)
        elif collection == "intents" and field == "layer":
            layer = item.get(field)
            if layer is not None and (
                not isinstance(layer, int) or isinstance(layer, bool) or not 0 <= layer <= 7
            ):
                diagnostics.append(
                    diagnostic(
                        "intent.layer", field_path, "must be null or an integer from 0 through 7"
                    )
                )
        elif collection == "rollout_stages" and field == "order":
            order = item.get(field)
            if (
                not isinstance(order, int)
                or isinstance(order, bool)
                or not 0 <= order <= 9007199254740991
            ):
                diagnostics.append(
                    diagnostic(
                        "rollout.order",
                        field_path,
                        "must be a non-negative JavaScript-safe integer",
                    )
                )
        elif field in NULLABLE_STRING_FIELDS.get(collection, set()):
            value = item.get(field)
            if value is not None and not isinstance(value, str):
                diagnostics.append(
                    diagnostic("record.field_type", field_path, "must be a string or null")
                )
        else:
            _require_string(item.get(field), field_path, diagnostics)


def _require_string(value: Any, path: str, diagnostics: list[Diagnostic]) -> None:
    if not isinstance(value, str) or not _js_strip(value):
        diagnostics.append(diagnostic("record.required_string", path, "must be a non-empty string"))
    elif path.endswith(".id") and value != _js_strip(value):
        diagnostics.append(
            diagnostic("record.id_whitespace", path, "id must not start or end with whitespace")
        )


def _require_string_array(value: Any, path: str, diagnostics: list[Diagnostic]) -> None:
    if not isinstance(value, list):
        diagnostics.append(diagnostic("record.string_array", path, "must be an array of strings"))
        return
    for index, item in enumerate(value):
        if not isinstance(item, str) or not _js_strip(item):
            diagnostics.append(
                diagnostic("record.string_array", f"{path}[{index}]", "must be a non-empty string")
            )
        elif item != _js_strip(item):
            diagnostics.append(
                diagnostic(
                    "record.value_whitespace",
                    f"{path}[{index}]",
                    "value must not start or end with whitespace",
                )
            )
    if len(value) != len(set(item for item in value if isinstance(item, str))):
        diagnostics.append(
            diagnostic("record.duplicate_value", path, "must not contain duplicate strings")
        )


def _reject_nonfinite(value: Any, path: str, diagnostics: list[Diagnostic]) -> None:
    if isinstance(value, float) and not math.isfinite(value):
        diagnostics.append(diagnostic("profile.nonfinite", path, "number must be finite"))
    elif isinstance(value, Mapping):
        for key, child in value.items():
            _reject_nonfinite(child, f"{path}.{key}", diagnostics)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _reject_nonfinite(child, f"{path}[{index}]", diagnostics)


def _reject_reserved_keys(value: Any, path: str, diagnostics: list[Diagnostic]) -> None:
    if isinstance(value, Mapping):
        for key, child in value.items():
            key_path = f"{path}.{key}"
            if isinstance(key, str) and key.lower() in RESERVED_PROFILE_KEYS:
                diagnostics.append(
                    diagnostic(
                        "profile.reserved_data",
                        key_path,
                        "target, authority, and credential data is not allowed in a profile",
                    )
                )
            _reject_reserved_keys(child, key_path, diagnostics)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _reject_reserved_keys(child, f"{path}[{index}]", diagnostics)


def _indexes(
    profile: Mapping[str, Any],
) -> tuple[dict[str, dict[str, Mapping[str, Any]]], list[Diagnostic]]:
    indexes: dict[str, dict[str, Mapping[str, Any]]] = {}
    diagnostics: list[Diagnostic] = []
    all_ids: dict[str, str] = {}
    for collection in COLLECTIONS:
        index: dict[str, Mapping[str, Any]] = {}
        for position, item in enumerate(records(profile, collection)):
            identifier = record_id(item)
            if identifier is None:
                continue
            path = f"$.{collection}[{position}].id"
            if identifier in index:
                diagnostics.append(
                    diagnostic("reference.duplicate_id", path, f"duplicate id {identifier!r}")
                )
            elif identifier in all_ids:
                diagnostics.append(
                    diagnostic(
                        "reference.ambiguous_id",
                        path,
                        f"id {identifier!r} is already used at {all_ids[identifier]}",
                    )
                )
            else:
                all_ids[identifier] = path
            index.setdefault(identifier, item)
        indexes[collection] = index
    return indexes, diagnostics


def _check_reference(
    value: Any,
    target: str,
    path: str,
    indexes: Mapping[str, Mapping[str, Mapping[str, Any]]],
    diagnostics: list[Diagnostic],
) -> None:
    if isinstance(value, str) and value and value not in indexes[target]:
        diagnostics.append(
            diagnostic("reference.broken", path, f"does not reference an existing {target} id")
        )


def _reference_diagnostics(
    profile: Mapping[str, Any], indexes: Mapping[str, Mapping[str, Mapping[str, Any]]]
) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    _references_in_records(profile, indexes, diagnostics)
    all_ids = {identifier for index in indexes.values() for identifier in index}
    for position, item in enumerate(records(profile, "unresolved")):
        for offset, identifier in enumerate(string_list(item.get("related_ids"))):
            if identifier not in all_ids:
                diagnostics.append(
                    diagnostic(
                        "reference.broken",
                        f"$.unresolved[{position}].related_ids[{offset}]",
                        "does not reference an existing profile id",
                    )
                )
    return diagnostics


def _references_in_records(
    profile: Mapping[str, Any],
    indexes: Mapping[str, Mapping[str, Mapping[str, Any]]],
    diagnostics: list[Diagnostic],
) -> None:
    specs = {
        "organizations": {"parent_id": "organizations"},
        "locations": {"organization_id": "organizations"},
        "cohorts": {"organization_id": "organizations", "location_ids": "locations"},
        "intents": {
            "cohort_ids": "cohorts",
            "scope_ids": "scope_blueprints",
            "depends_on": "intents",
        },
        "scope_blueprints": {
            "cohort_ids": "cohorts",
            "organization_ids": "organizations",
            "location_ids": "locations",
            "depends_on": "scope_blueprints",
        },
        "assignments": {
            "intent_id": "intents",
            "scope_id": "scope_blueprints",
            "rollout_stage_id": "rollout_stages",
        },
        "rollout_stages": {"depends_on": "rollout_stages"},
    }
    for collection, fields in specs.items():
        for position, item in enumerate(records(profile, collection)):
            for field, target in fields.items():
                value = item.get(field)
                path = f"$.{collection}[{position}].{field}"
                if isinstance(value, list):
                    for offset, identifier in enumerate(value):
                        _check_reference(
                            identifier, target, f"{path}[{offset}]", indexes, diagnostics
                        )
                elif value is not None:
                    _check_reference(value, target, path, indexes, diagnostics)


def _cycle_diagnostics(profile: Mapping[str, Any]) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    for collection, dependency_field in (
        ("organizations", "parent_id"),
        ("intents", "depends_on"),
        ("scope_blueprints", "depends_on"),
        ("rollout_stages", "depends_on"),
    ):
        graph: dict[str, list[str]] = {}
        for item in records(profile, collection):
            identifier = record_id(item)
            if identifier is None:
                continue
            raw = item.get(dependency_field)
            graph[identifier] = [raw] if isinstance(raw, str) and raw else string_list(raw)
        _find_cycles(collection, dependency_field, graph, diagnostics)
    return diagnostics


def _find_cycles(
    collection: str,
    dependency_field: str,
    graph: Mapping[str, list[str]],
    diagnostics: list[Diagnostic],
) -> None:
    complete: set[str] = set()
    reported: set[tuple[str, ...]] = set()
    for start in sorted(graph):
        if start in complete:
            continue
        # Depth-first with an explicit stack: a long dependency chain must not hit Python's recursion limit.
        path = [start]
        on_path = {start}
        pending = [iter(sorted(graph[start]))]
        while pending:
            dependency = next(pending[-1], None)
            if dependency is None:
                pending.pop()
                node = path.pop()
                on_path.discard(node)
                complete.add(node)
            elif dependency in complete or dependency not in graph:
                continue
            elif dependency in on_path:
                cycle = tuple(path[path.index(dependency) :] + [dependency])
                canonical = tuple(sorted(set(cycle)))
                if canonical not in reported:
                    reported.add(canonical)
                    diagnostics.append(
                        diagnostic(
                            "reference.cycle",
                            f"$.{collection}",
                            f"{dependency_field} cycle: {_cycle_text(cycle)}",
                        )
                    )
            else:
                path.append(dependency)
                on_path.add(dependency)
                pending.append(iter(sorted(graph[dependency])))


def _cycle_text(cycle: tuple[str, ...]) -> str:
    # A cycle can run through every record; naming all of them once per cycle passes the response limit.
    if len(cycle) <= MAX_CYCLE_NAMES:
        return " -> ".join(cycle)
    shown = [*cycle[: MAX_CYCLE_NAMES - 2], "...", cycle[-1]]
    return f"{' -> '.join(shown)} ({len(cycle) - 1} records)"


def validate_profile(profile: Any) -> dict[str, Any]:
    """Return deterministic diagnostics without rejecting incomplete drafts."""
    diagnostics = _structural_diagnostics(profile)
    if isinstance(profile, Mapping):
        indexes, index_diagnostics = _indexes(profile)
        diagnostics.extend(index_diagnostics)
        diagnostics.extend(_reference_diagnostics(profile, indexes))
        diagnostics.extend(_cycle_diagnostics(profile))
        diagnostics.extend(semantic_diagnostics(profile, indexes))
    diagnostics.sort(
        key=lambda item: (item["severity"], item["path"], item["code"], item["message"])
    )
    return {
        "profile_digest": canonical_sha256(profile),
        "diagnostics": diagnostics,
        "valid": not any(item["severity"] == "error" for item in diagnostics),
    }
