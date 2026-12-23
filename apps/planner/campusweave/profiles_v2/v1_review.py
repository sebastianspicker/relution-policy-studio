"""Records what a v1 profile says but profile v2 cannot hold, as decisions for a reviewer."""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

from .model import string_list
from .v1_fields import named, nullable_text, objects, text
from .v1_groups import Resolved, group_index, resolved_constraints

_REPRESENTED_DIMENSIONS = {
    "platform",
    "cohort",
    "persona",
    "location",
    "ownership",
    "role",
    "function",
}


def _review(
    identifier: str, name: str, facts: Any, related: str, requirement: str
) -> dict[str, Any]:
    description = (
        facts
        if isinstance(facts, str)
        else json.dumps(facts, ensure_ascii=False, sort_keys=True, default=str)
    )
    return {
        "id": identifier,
        "name": name,
        "description": description,
        "related_ids": [related] if related else [],
        "requirements": [requirement],
    }


def _facts(item: Mapping[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    """The given fields that carry something: empty lists and `false` restrict nothing."""
    return {key: item[key] for key in keys if item.get(key)}


def _declared_inputs(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            **named(item, "input_id", "description"),
            "description": nullable_text(item.get("description")),
            "related_ids": [],
            "requirements": [
                *(value for value in (text(item.get("resolution_evidence")),) if value),
                *(f"blocks {gate}" for gate in string_list(item.get("blocks_gate_ids"))),
            ],
        }
        for item in objects(profile.get("unresolved_inputs"))
    ]


def _ownership_and_roles() -> dict[str, Any]:
    return {
        "id": "conversion.v1.ownership-role",
        "name": "Confirm ownership and functional roles",
        "description": (
            "V1 API roles and cohort membership authorities are not functional roles or "
            "setting ownership. Confirm both explicitly before use."
        ),
        "related_ids": [],
        "requirements": ["ownership inventory", "functional role decision"],
    }


def _scopes(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    result = []
    for item in objects(profile.get("group_blueprints")):
        if text(item.get("primary_dimension")) not in _REPRESENTED_DIMENSIONS:
            identifier = text(item.get("group_id"))
            keys = ("primary_dimension", "values", "referenced_group_ids", "membership_mode")
            result.append(
                _review(
                    f"conversion.scope.{identifier}",
                    "Review unrepresented legacy scope",
                    {key: item.get(key) for key in keys},
                    identifier,
                    "explicit scope interpretation",
                )
            )
        if item.get("filter_tree"):
            identifier = text(item.get("group_id"))
            result.append(
                _review(
                    f"conversion.scope.{identifier}.filter",
                    "Review legacy group filter",
                    {"filter_tree": item["filter_tree"]},
                    identifier,
                    "explicit scope interpretation",
                )
            )
    groups = group_index(profile)
    memo: dict[str, Resolved] = {}
    for identifier in groups:
        emptied = resolved_constraints(groups, identifier, memo)[1]
        if emptied:
            result.append(
                _review(
                    f"conversion.scope.{identifier}.empty-intersection",
                    "Review empty legacy scope intersection",
                    "The referenced groups constrain "
                    + ", ".join(emptied)
                    + " but share no common value, so the scope would look unconstrained.",
                    identifier,
                    "explicit scope interpretation",
                )
            )
    return result


def _policies(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    result = []
    for item in objects(profile.get("policy_units")):
        identifier = text(item.get("policy_id"))
        writers = [
            {key: setting.get(key) for key in ("setting_key", "writer_scope", "desired_outcome")}
            for setting in objects(item.get("intent_settings"))
        ]
        if writers:
            result.append(
                _review(
                    f"conversion.writer.{identifier}",
                    "Review legacy setting writer scopes",
                    writers,
                    identifier,
                    "ownership and setting writer review",
                )
            )
        keys = ("models", "exclusions", "prerequisites", "usability_safeguards")
        limits = _facts(item, (*keys, "impact_tier_floor"))
        if limits:
            result.append(
                _review(
                    f"conversion.policy.{identifier}",
                    "Review legacy policy limits",
                    limits,
                    identifier,
                    "models, exclusions, prerequisites and safeguards review",
                )
            )
    return result


def _narrowed_assignments(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    """An assignment can reach fewer people or devices than its policy; an intent with a scope cannot say so."""
    policies = {text(item.get("policy_id")): item for item in objects(profile.get("policy_units"))}
    groups = group_index(profile)
    memo: dict[str, Resolved] = {}
    result = []
    for item in objects(profile.get("assignment_intents")):
        identifier = text(item.get("assignment_id"))
        policy = policies.get(text(item.get("policy_id")), {})
        scope_id = text(item.get("scope_blueprint_id"))
        reached = set(string_list(policy.get("cohort_ids")))
        if scope_id in groups:
            scoped = set(resolved_constraints(groups, scope_id, memo)[0]["cohort_ids"])
            reached = (reached & scoped) if reached and scoped else (reached or scoped)
        narrowed: dict[str, Any] = {}
        cohorts = string_list(item.get("cohort_ids"))
        if cohorts and set(cohorts) != reached:
            narrowed["cohort_ids"] = cohorts
        model = text(item.get("model"))
        if model and string_list(policy.get("models")) != [model]:
            narrowed["model"] = model
        platform = text(item.get("platform"))
        if platform and platform != text(policy.get("platform")):
            narrowed["platform"] = platform
        impact = item.get("impact_tier_floor")
        if impact and impact != policy.get("impact_tier_floor"):
            narrowed["impact_tier_floor"] = impact
        if narrowed:
            result.append(
                _review(
                    f"conversion.assignment.{identifier}",
                    "Review narrowed legacy assignment",
                    {**narrowed, "notes": string_list(item.get("notes"))},
                    identifier,
                    "explicit assignment population",
                )
            )
    return result


def _cohorts(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    keys = ("eligible_models", "expiry_required", "privileged", "prohibited_capabilities")
    return [
        _review(
            f"conversion.cohort.{identifier}",
            "Review legacy cohort limits",
            facts,
            identifier,
            "eligible models and prohibited capabilities review",
        )
        for item in objects(profile.get("functional_cohorts"))
        if (facts := _facts(item, keys))
        for identifier in (text(item.get("cohort_id")),)
    ]


def _persona_rules(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    units = {text(item.get("unit_id")) for item in objects(profile.get("organization_units"))}
    keys = (
        "unit_id",
        "default_cohort_id",
        "permitted_cohort_ids",
        "prohibited_cohort_ids",
        "activation_mode",
        "approval_requirements",
        "usability_safeguards",
    )
    result = []
    for item in objects(profile.get("department_persona_rules")):
        unit = text(item.get("unit_id"))
        result.append(
            _review(
                f"conversion.persona-rule.{text(item.get('rule_id'))}",
                "Review legacy department rule",
                _facts(item, keys),
                unit if unit in units else "",
                "permitted and prohibited cohorts review",
            )
        )
    return result


def _unordered_stages(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        _review(
            f"conversion.stage.{identifier}",
            "Review legacy stage without an order",
            "The source keeps this ring outside the promotion chain. Profile v2 needs an order, "
            "so the converted stage has order 0 like the first ring.",
            identifier,
            "rollout order decision",
        )
        for item in objects(profile.get("rollout_rings"))
        if item.get("order") is None
        for identifier in (text(item.get("ring_id")),)
    ]


def _organizations(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        _review(
            f"conversion.organization.{identifier}",
            "Review legacy organization facts",
            facts,
            identifier,
            "data risk and default location review",
        )
        for item in objects(profile.get("organization_units"))
        if (facts := _facts(item, ("data_risk", "default_location_ids")))
        for identifier in (text(item.get("unit_id")),)
    ]


def _ring_conditions(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    keys = (
        "scope_rule",
        "scope_mode",
        "target_percentage",
        "minimum_devices",
        "minimum_business_days",
        "approval_required",
        "requires_frozen_membership",
        "dynamic_membership_allowed",
        "promotion_requires_new_plan",
    )
    return [
        _review(
            f"conversion.ring.{identifier}",
            "Review legacy rollout conditions",
            facts,
            identifier,
            "rollout scope, size and approval review",
        )
        for item in objects(profile.get("rollout_rings"))
        if (facts := _facts(item, keys))
        for identifier in (text(item.get("ring_id")),)
    ]


def _activation_gates(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    gates = objects(profile.get("activation_gates"))
    keys = ("gate_id", "label", "order", "status", "required_evidence", "blocks")
    if not gates:
        return []
    return [
        _review(
            "conversion.v1.activation-gates",
            "Review legacy activation gates",
            [_facts(item, keys) for item in gates],
            "",
            "activation evidence review",
        )
    ]


def unresolved_records(profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [
        *_declared_inputs(profile),
        _ownership_and_roles(),
        *_scopes(profile),
        *_policies(profile),
        *_narrowed_assignments(profile),
        *_cohorts(profile),
        *_persona_rules(profile),
        *_unordered_stages(profile),
        *_ring_conditions(profile),
        *_organizations(profile),
        *_activation_gates(profile),
    ]
