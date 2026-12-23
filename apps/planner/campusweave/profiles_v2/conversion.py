"""Conservative conversion from the genuine checked-in v1 profile shape."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .model import string_list
from .v1_fields import named, nullable_text, objects, text
from .v1_groups import Resolved, group_constraints, group_index, resolved_constraints
from .v1_input import input_diagnostics
from .v1_review import unresolved_records
from .validation import validate_profile


def _organizations(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    result = []
    for item in objects(profile.get("organization_units")):
        result.append(
            {
                **named(item, "unit_id"),
                "parent_id": nullable_text(item.get("parent_unit_id")),
                "description": nullable_text(item.get("kind")),
                "requirements": string_list(item.get("usability_requirements")),
            }
        )
    return result


def _locations(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            **named(item, "location_id"),
            "organization_id": None,
            "description": nullable_text(item.get("role")),
            "requirements": [],
        }
        for item in objects(profile.get("locations"))
    ]


def _cohorts(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            **named(item, "cohort_id"),
            "organization_id": None,
            "location_ids": [],
            "role": None,
            "ownership": None,
            "requirements": string_list(item.get("usability_requirements")),
        }
        for item in objects(profile.get("functional_cohorts"))
    ]


def _layers(profile: Mapping[str, Any]) -> dict[str, int]:
    result: dict[str, int] = {}
    for item in objects(profile.get("policy_layers")):
        identifier, order = item.get("layer_id"), item.get("order")
        if isinstance(identifier, str) and isinstance(order, int) and not isinstance(order, bool):
            result[identifier] = order
    return result


def _intent_outcome(item: Mapping[str, Any]) -> str:
    outcomes = [
        setting["desired_outcome"]
        for setting in objects(item.get("intent_settings"))
        if isinstance(setting.get("desired_outcome"), str) and setting["desired_outcome"].strip()
    ]
    return "; ".join(outcomes) or text(item.get("label"))


def _intents(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    layers = _layers(profile)
    assignments = objects(profile.get("assignment_intents"))
    result = []
    for item in objects(profile.get("policy_units")):
        identifier = text(item.get("policy_id"))
        settings = objects(item.get("intent_settings"))
        result.append(
            {
                **named(item, "policy_id"),
                "outcome": _intent_outcome(item),
                "platform": text(item.get("platform")),
                "ownership": None,
                "role": None,
                "cohort_ids": string_list(item.get("cohort_ids")),
                "layer": layers.get(text(item.get("layer_id"))),
                "scope_ids": sorted(
                    {
                        assignment["scope_blueprint_id"]
                        for assignment in assignments
                        if assignment.get("policy_id") == identifier
                        and isinstance(assignment.get("scope_blueprint_id"), str)
                    }
                ),
                "depends_on": [],
                "requirements": sorted(
                    {
                        setting["setting_key"]
                        for setting in settings
                        if isinstance(setting.get("setting_key"), str)
                    }
                ),
            }
        )
    return result


def _scope_blueprints(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    groups = group_index(profile)
    memo: dict[str, Resolved] = {}
    result = []
    for item in objects(profile.get("group_blueprints")):
        identifier = text(item.get("group_id"))
        constraints = (
            resolved_constraints(groups, identifier, memo)[0]
            if groups.get(identifier) is item
            else group_constraints(item)
        )
        result.append(
            {
                **named(item, "group_id"),
                **constraints,
                "depends_on": string_list(item.get("referenced_group_ids")),
                "requirements": [value for value in (text(item.get("membership_mode")),) if value],
            }
        )
    return result


def _assignments(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            **named(item, "assignment_id", "assignment_id"),
            "intent_id": text(item.get("policy_id")),
            "scope_id": text(item.get("scope_blueprint_id")),
            "rollout_stage_id": nullable_text(item.get("ring_id")),
            "requirements": string_list(item.get("notes")),
        }
        for item in objects(profile.get("assignment_intents"))
    ]


def _rollout_stages(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    result = []
    for item in objects(profile.get("rollout_rings")):
        predecessor = item.get("predecessor_ring_id")
        order = item.get("order")
        result.append(
            {
                **named(item, "ring_id"),
                "order": order if isinstance(order, int) and not isinstance(order, bool) else 0,
                "depends_on": [predecessor] if isinstance(predecessor, str) else [],
                "requirements": string_list(item.get("rollback_thresholds")),
            }
        )
    return result


def _converted_profile(profile: Mapping[str, Any]) -> dict[str, Any]:
    package = profile.get("package") if isinstance(profile.get("package"), Mapping) else {}
    package = package if isinstance(package, Mapping) else {}
    identifier = text(package.get("package_id"))
    name = text(package.get("institution_label"))
    return {
        "schema_version": 2,
        "id": f"{identifier}.v2" if identifier else "",
        "name": name,
        "organizations": _organizations(profile),
        "locations": _locations(profile),
        "cohorts": _cohorts(profile),
        "intents": _intents(profile),
        "scope_blueprints": _scope_blueprints(profile),
        "assignments": _assignments(profile),
        "rollout_stages": _rollout_stages(profile),
        "unresolved": unresolved_records(profile),
    }


def convert_v1_profile(profile: Any) -> dict[str, Any]:
    """Convert only representable v1 intent and preserve ambiguity as unresolved work."""
    converted = (
        _converted_profile(profile) if isinstance(profile, Mapping) else _converted_profile({})
    )
    validation = validate_profile(converted)
    diagnostics = [
        {
            "severity": "error",
            "code": "conversion.ownership_role_ambiguous",
            "path": "$.unresolved",
            "message": "v1 ownership and API roles require explicit functional interpretation",
        },
        *input_diagnostics(profile),
        *validation["diagnostics"],
    ]
    return {
        "profile": converted,
        "diagnostics": diagnostics,
        "valid": not any(item["severity"] == "error" for item in diagnostics),
    }
