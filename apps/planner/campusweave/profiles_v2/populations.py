"""Decides whether a scope still reaches one of the cohorts that it or its intent names."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .model import string_list

Record = Mapping[str, Any]
_SHOWN_LOCATIONS = 3


class _Units:
    """Organizations a scope allows, with everything above and below: a department belongs to its faculty."""

    def __init__(self, allowed: list[str], organizations: Mapping[str, Record]) -> None:
        self._organizations = organizations
        self._above: set[str] = set()
        for item in allowed:
            current: Any = item
            while isinstance(current, str) and current and current not in self._above:
                self._above.add(current)
                current = self._parent(current)
        self._below = dict.fromkeys(allowed, True)

    def _parent(self, unit: str) -> Any:
        return self._organizations.get(unit, {}).get("parent_id")

    def share(self, unit: str) -> bool:
        return unit in self._above or self._is_below(unit)

    def _is_below(self, unit: str) -> bool:
        # The answer is kept for every unit on the way, so long chains and many cohorts stay fast.
        path: list[str] = []
        current: Any = unit
        while isinstance(current, str) and current and current not in self._below:
            self._below[current] = False  # also ends a cycle
            path.append(current)
            current = self._parent(current)
        found = isinstance(current, str) and self._below.get(current, False)
        self._below.update(dict.fromkeys(path, found))
        return found


class Limits:
    """The limits of one scope, or the role of one intent, that a cohort can contradict."""

    def __init__(
        self,
        *,
        ownerships: list[str],
        roles: list[str],
        organizations: _Units | None = None,
        locations: list[str],
    ) -> None:
        self._ownerships = set(ownerships)
        self._roles = set(roles)
        self._organizations = organizations
        self._locations = set(locations)

    @classmethod
    def of_scope(cls, scope: Record, organizations: Mapping[str, Record]) -> Limits:
        allowed = string_list(scope.get("organization_ids"))
        return cls(
            ownerships=string_list(scope.get("ownerships")),
            roles=string_list(scope.get("roles")),
            organizations=_Units(allowed, organizations) if allowed else None,
            locations=string_list(scope.get("location_ids")),
        )

    @classmethod
    def of_intent(cls, intent: Record) -> Limits:
        # An older plan may name a team as the ownership of an intent, so only its scopes are compared with it.
        role = intent.get("role")
        return cls(
            ownerships=[], roles=[role] if isinstance(role, str) and role else [], locations=[]
        )

    def contradictions(self, cohort: Record) -> list[str]:
        result = []
        for name, allowed in (("ownership", self._ownerships), ("role", self._roles)):
            own = cohort.get(name)
            if allowed and isinstance(own, str) and own and own not in allowed:
                result.append(f"{name} {own!r}")
        unit = cohort.get("organization_id")
        if self._organizations and isinstance(unit, str) and unit:
            if not self._organizations.share(unit):
                result.append(f"organization {unit!r}")
        sites = string_list(cohort.get("location_ids"))
        if self._locations and sites and self._locations.isdisjoint(sites):
            more = len(sites) - _SHOWN_LOCATIONS
            shown = ", ".join(sites[:_SHOWN_LOCATIONS]) + (f" and {more} more" if more > 0 else "")
            result.append(f"locations {shown!r}")
        return result

    def excluded(self, cohort_ids: list[str], cohorts: Mapping[str, Record]) -> list[str]:
        """Why nobody is left, told by the first cohort; empty when at least one of the cohorts fits."""
        first: list[str] = []
        for cohort_id in cohort_ids:
            reasons = self.contradictions(cohorts.get(cohort_id, {}))
            if not reasons:
                return []
            first = first or [f"cohort {cohort_id!r} has {reason}" for reason in reasons]
        return first
