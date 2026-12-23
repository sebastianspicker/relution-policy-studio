"""Names every part of a document that is no v1 profile; the conversion skips it, so it would vanish unnoticed."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from typing import Any

from .v1_fields import objects

V1_DOCUMENT_TYPE = "relution-university-offline-desired-state"
_Shape = tuple[str, Callable[[Any], bool]]


def _is_text(value: Any) -> bool:
    return isinstance(value, str)


_TEXT: _Shape = ("must be a text", _is_text)
_TEXT_OR_NULL: _Shape = ("must be a text or null", lambda v: v is None or _is_text(v))
_TEXTS: _Shape = (
    "must be an array of texts",
    lambda v: isinstance(v, list) and all(map(_is_text, v)),
)
_ORDER: _Shape = (
    "must be a whole number or null",
    lambda v: v is None or (isinstance(v, int) and not isinstance(v, bool)),
)
_OBJECTS: _Shape = (
    "must be an array of objects",
    lambda v: isinstance(v, list) and all(isinstance(item, Mapping) for item in v),
)

# The fields that the conversion reads. A wrong type would be read as "nothing", which often means "everybody".
_SECTIONS: dict[str, dict[str, _Shape]] = {
    "organization_units": {
        "unit_id": _TEXT,
        "label": _TEXT,
        "parent_unit_id": _TEXT_OR_NULL,
        "kind": _TEXT_OR_NULL,
        "usability_requirements": _TEXTS,
        "default_location_ids": _TEXTS,
    },
    "locations": {"location_id": _TEXT, "label": _TEXT, "role": _TEXT_OR_NULL},
    "functional_cohorts": {
        "cohort_id": _TEXT,
        "label": _TEXT,
        "usability_requirements": _TEXTS,
        "eligible_models": _TEXTS,
        "prohibited_capabilities": _TEXTS,
    },
    "department_persona_rules": {
        "rule_id": _TEXT,
        "unit_id": _TEXT,
        "permitted_cohort_ids": _TEXTS,
        "prohibited_cohort_ids": _TEXTS,
    },
    "policy_layers": {"layer_id": _TEXT, "order": _ORDER},
    "policy_units": {
        "policy_id": _TEXT,
        "label": _TEXT,
        "layer_id": _TEXT_OR_NULL,
        "platform": _TEXT,
        "cohort_ids": _TEXTS,
        "models": _TEXTS,
        "exclusions": _TEXTS,
        "prerequisites": _TEXTS,
        "usability_safeguards": _TEXTS,
        "intent_settings": _OBJECTS,
    },
    "group_blueprints": {
        "group_id": _TEXT,
        "label": _TEXT,
        "primary_dimension": _TEXT,
        "values": _TEXTS,
        "referenced_group_ids": _TEXTS,
        "membership_mode": _TEXT_OR_NULL,
        "membership_authority": _TEXT_OR_NULL,
    },
    "assignment_intents": {
        "assignment_id": _TEXT,
        "policy_id": _TEXT,
        "scope_blueprint_id": _TEXT,
        "ring_id": _TEXT_OR_NULL,
        "cohort_ids": _TEXTS,
        "model": _TEXT_OR_NULL,
        "platform": _TEXT_OR_NULL,
        "notes": _TEXTS,
    },
    "rollout_rings": {
        "ring_id": _TEXT,
        "label": _TEXT,
        "order": _ORDER,
        "predecessor_ring_id": _TEXT_OR_NULL,
        "rollback_thresholds": _TEXTS,
    },
    "unresolved_inputs": {
        "input_id": _TEXT,
        "description": _TEXT,
        "resolution_evidence": _TEXT_OR_NULL,
        "blocks_gate_ids": _TEXTS,
    },
}
_SETTING: dict[str, _Shape] = {"setting_key": _TEXT, "desired_outcome": _TEXT_OR_NULL}


def _problem(path: str, message: str) -> dict[str, Any]:
    return {
        "severity": "error",
        "code": "conversion.input_invalid",
        "path": path,
        "message": message,
    }


def _first(paths: list[str], message: str) -> list[dict[str, Any]]:
    """One diagnostic per kind of mistake, so that a large file cannot outgrow the response limit."""
    more = f" (and {len(paths) - 1} more like it)" if len(paths) > 1 else ""
    return [_problem(paths[0], message + more)] if paths else []


def _field_problems(
    items: Iterable[tuple[str, Mapping[str, Any]]], fields: Mapping[str, _Shape]
) -> list[dict[str, Any]]:
    found: dict[str, list[str]] = {}
    for path, item in items:
        for name, (_, matches) in fields.items():
            if name in item and not matches(item[name]):
                found.setdefault(name, []).append(f"{path}.{name}")
    return [
        entry
        for name, (message, _) in fields.items()
        for entry in _first(found.get(name, []), message)
    ]


def _unknown_layers(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    known = {
        item["layer_id"]
        for item in objects(profile.get("policy_layers"))
        if _is_text(item.get("layer_id"))
    }
    units = profile.get("policy_units")
    paths = [
        f"$.policy_units[{index}].layer_id"
        for index, item in enumerate(units if isinstance(units, list) else [])
        if isinstance(item, Mapping)
        and _is_text(item.get("layer_id"))
        and item["layer_id"] not in known
    ]
    return _first(paths, "names no layer of policy_layers")


def input_diagnostics(profile: Any) -> list[dict[str, Any]]:
    if not isinstance(profile, Mapping):
        return [_problem("$", "is not a v1 profile object")]
    result = []
    if profile.get("document_type") != V1_DOCUMENT_TYPE:
        result.append(_problem("$.document_type", f"must be {V1_DOCUMENT_TYPE}"))
    package = profile.get("package")
    if isinstance(package, Mapping):
        names = {"package_id": _TEXT, "institution_label": _TEXT}
        result.extend(_field_problems([("$.package", package)], names))
    else:
        result.append(_problem("$.package", "must be an object"))
    for section, fields in _SECTIONS.items():
        items = profile.get(section)
        if not isinstance(items, list):
            result.append(_problem(f"$.{section}", "must be an array"))
            continue
        paths = [(f"$.{section}[{index}]", item) for index, item in enumerate(items)]
        result.extend(
            _first([p for p, item in paths if not isinstance(item, Mapping)], "must be an object")
        )
        records = [(p, item) for p, item in paths if isinstance(item, Mapping)]
        result.extend(_field_problems(records, fields))
        if section == "policy_units":
            settings = [
                (f"{path}.intent_settings[{index}]", setting)
                for path, item in records
                if isinstance(item.get("intent_settings"), list)
                for index, setting in enumerate(item["intent_settings"])
                if isinstance(setting, Mapping)
            ]
            result.extend(_field_problems(settings, _SETTING))
    if "activation_gates" in profile and not _OBJECTS[1](profile["activation_gates"]):
        result.append(_problem("$.activation_gates", _OBJECTS[0]))
    return [*result, *_unknown_layers(profile)]
