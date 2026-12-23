"""Rules about how the records of a profile fit together."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from .diagnostics import Diagnostic, diagnostic
from .model import records, string_list
from .populations import Limits

EVERY_PLATFORM = "cross_platform_outcome"
Indexes = Mapping[str, Mapping[str, Mapping[str, Any]]]


def semantic_diagnostics(profile: Mapping[str, Any], indexes: Indexes) -> list[Diagnostic]:
    return [
        *_compatibility_diagnostics(profile, indexes),
        *_cohort_diagnostics(profile, indexes),
        *_stage_order_diagnostics(profile, indexes),
        *_ownership_diagnostics(profile),
    ]


def _stage_order_diagnostics(profile: Mapping[str, Any], indexes: Indexes) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    for position, stage in enumerate(records(profile, "rollout_stages")):
        order = stage.get("order")
        for dependency in string_list(stage.get("depends_on")):
            earlier = indexes["rollout_stages"].get(dependency, {}).get("order")
            if isinstance(order, int) and isinstance(earlier, int) and order <= earlier:
                diagnostics.append(
                    diagnostic(
                        "rollout.order",
                        f"$.rollout_stages[{position}].order",
                        f"must be greater than the order of {dependency!r}, which comes first",
                    )
                )
    return diagnostics


def _cohort_diagnostics(profile: Mapping[str, Any], indexes: Indexes) -> list[Diagnostic]:
    """A scope or intent reaches nobody when every cohort it names contradicts it; one that fits is enough."""
    diagnostics: list[Diagnostic] = []
    for collection in ("scope_blueprints", "intents"):
        for position, item in enumerate(records(profile, collection)):
            cohort_ids = string_list(item.get("cohort_ids"))
            limits = (
                Limits.of_scope(item, indexes["organizations"])
                if collection == "scope_blueprints"
                else Limits.of_intent(item)
            )
            every = f"none of its {len(cohort_ids)} cohorts fits, " if len(cohort_ids) > 1 else ""
            diagnostics.extend(
                diagnostic(
                    "cohort.incompatible",
                    f"$.{collection}[{position}].cohort_ids[0]",
                    f"selects nobody: {every}{reason}",
                )
                for reason in limits.excluded(cohort_ids, indexes["cohorts"])
            )
    return diagnostics


def _compatibility_diagnostics(profile: Mapping[str, Any], indexes: Indexes) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    excluded = _ExcludedCohorts(indexes)
    for position, intent in enumerate(records(profile, "intents")):
        for offset, scope_id in enumerate(string_list(intent.get("scope_ids"))):
            scope = indexes["scope_blueprints"].get(scope_id)
            if scope is not None:
                path = f"$.intents[{position}].scope_ids[{offset}]"
                diagnostics.extend(_scope_mismatches(intent, scope, path))
                diagnostics.extend(excluded.diagnostics(intent, scope, path))
    for position, assignment in enumerate(records(profile, "assignments")):
        intent_id, scope_id = assignment.get("intent_id"), assignment.get("scope_id")
        intent = indexes["intents"].get(intent_id) if isinstance(intent_id, str) else None
        scope = indexes["scope_blueprints"].get(scope_id) if isinstance(scope_id, str) else None
        if intent is None or scope is None:
            continue
        if not any(
            string_list(scope.get(name))
            for name in (
                "cohort_ids",
                "organization_ids",
                "location_ids",
                "platforms",
                "ownerships",
                "roles",
            )
        ):
            diagnostics.append(
                diagnostic(
                    "scope.unconstrained",
                    f"$.assignments[{position}].scope_id",
                    "assignment scope has no explicit population or applicability constraint",
                )
            )
        declared_scopes = string_list(intent.get("scope_ids"))
        if declared_scopes and scope_id not in declared_scopes:
            diagnostics.append(
                diagnostic(
                    "scope.incompatible",
                    f"$.assignments[{position}].scope_id",
                    "assignment scope is outside the intent's declared scopes",
                )
            )
        path = f"$.assignments[{position}].scope_id"
        diagnostics.extend(_scope_mismatches(intent, scope, path))
        diagnostics.extend(excluded.diagnostics(intent, scope, path))
    return diagnostics


class _ExcludedCohorts:
    """Names a scope whose limits leave none of the cohorts that the intent names."""

    def __init__(self, indexes: Indexes) -> None:
        self._indexes = indexes
        self._limits: dict[int, Limits] = {}
        self._reasons: dict[tuple[int, int], list[str]] = {}

    def diagnostics(
        self, intent: Mapping[str, Any], scope: Mapping[str, Any], path: str
    ) -> list[Diagnostic]:
        pair = (id(intent), id(scope))
        if pair not in self._reasons:
            limits = self._limits.get(id(scope)) or Limits.of_scope(
                scope, self._indexes["organizations"]
            )
            self._limits[id(scope)] = limits
            cohort_ids = string_list(intent.get("cohort_ids"))
            self._reasons[pair] = limits.excluded(cohort_ids, self._indexes["cohorts"])[:1]
        return [
            diagnostic("scope.incompatible", path, f"scope reaches no cohort of the intent: {why}")
            for why in self._reasons[pair]
        ]


def _scope_mismatches(
    intent: Mapping[str, Any], scope: Mapping[str, Any], path: str
) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    for scalar, array in (
        ("platform", "platforms"),
        ("ownership", "ownerships"),
        ("role", "roles"),
    ):
        value, allowed = intent.get(scalar), string_list(scope.get(array))
        if isinstance(value, str) and value and allowed and value not in allowed:
            diagnostics.append(
                diagnostic("scope.incompatible", path, f"scope excludes intent {scalar} {value!r}")
            )
    intended_cohorts = set(string_list(intent.get("cohort_ids")))
    scoped_cohorts = set(string_list(scope.get("cohort_ids")))
    if intended_cohorts and scoped_cohorts and not intended_cohorts.issubset(scoped_cohorts):
        diagnostics.append(
            diagnostic("scope.incompatible", path, "scope excludes one or more intent cohorts")
        )
    return diagnostics


@dataclass
class _Reach:
    """Whom the earlier intents of one owner, platform and requirement address."""

    everybody: bool = False
    cohorts: set[str] = field(default_factory=set)

    def add(self, cohorts: list[str]) -> None:
        self.everybody = self.everybody or not cohorts
        self.cohorts.update(cohorts)

    def overlaps(self, cohorts: list[str]) -> bool:
        return self.everybody or not cohorts or not self.cohorts.isdisjoint(cohorts)


def _ownership_diagnostics(profile: Mapping[str, Any]) -> list[Diagnostic]:
    # One diagnostic per intent, not per pair: pairs grow quadratically past the stdio response cap.
    # Earlier intents are kept per requirement, owner and platform, so their number does not matter.
    diagnostics: list[Diagnostic] = []
    earlier: dict[str, dict[tuple[str, str | None], _Reach]] = {}
    for position, intent in enumerate(records(profile, "intents")):
        owner = intent.get("ownership")
        if not isinstance(owner, str) or not owner:
            continue
        raw_platform = intent.get("platform")
        platform = raw_platform if isinstance(raw_platform, str) else None
        cohorts = string_list(intent.get("cohort_ids"))
        shared: list[str] = []
        for requirement in sorted(set(string_list(intent.get("requirements")))):
            seen = earlier.setdefault(requirement, {})
            if any(
                other_owner != owner
                and _platforms_overlap(platform, other_platform)
                and reach.overlaps(cohorts)
                for (other_owner, other_platform), reach in seen.items()
            ):
                shared.append(requirement)
            seen.setdefault((owner, platform), _Reach()).add(cohorts)
        if shared:
            diagnostics.append(
                diagnostic(
                    "ownership.conflict",
                    f"$.intents[{position}].ownership",
                    f"conflicting owners for requirements: {', '.join(shared)}; "
                    "give each device ownership a cohort of its own",
                )
            )
    return diagnostics


def _platforms_overlap(left: str | None, right: str | None) -> bool:
    return left == right or None in (left, right) or EVERY_PLATFORM in (left, right)
