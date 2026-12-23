"""Which way a numeric limit gets stricter, and how two values of one field combine."""

from __future__ import annotations

from typing import Any

# One table for every source and target: the names mean the same wherever they occur.
LIMIT_DIRECTIONS = {
    "askForPasswordDelay": "atMost",
    "history": "atLeast",
    "idleTime": "atMost",
    "inactivityTimeUntilScreenSaver": "atMost",
    "loginWindowIdleTime": "atMost",
    "maxFailAttempts": "atMost",
    "maxFailedAttempts": "atMost",
    "maxFailedPasswordsForWipe": "atMost",
    "maxGracePeriod": "atMost",
    "maxGracePeriodMinutes": "atMost",
    "maxInactivity": "atMost",
    "maxInactivityMinutes": "atMost",
    "maxInactivityTime": "atMost",
    "minLength": "atLeast",
    "passcodeHistory": "atLeast",
    "pinHistory": "atLeast",
    "screenTimeout": "atMost",
    "signatureUpdateInterval": "atMost",
}
# Everywhere else an upper limit of 0 means "no limit", so 0 is not stricter there.
ZERO_IS_STRICTEST = {"askForPasswordDelay", "maxGracePeriod", "maxGracePeriodMinutes"}


def limit_direction(path: tuple[str, ...]) -> str | None:
    """Return atLeast or atMost for a numeric field with a known direction."""

    return LIMIT_DIRECTIONS.get(path[-1]) if path else None


def is_number(value: Any) -> bool:
    """Exclude booleans, which Python counts as integers."""

    return isinstance(value, (int, float)) and not isinstance(value, bool)


def is_text_set(value: Any) -> bool:
    """A list of plain strings names set members, such as disabled features."""

    return (
        isinstance(value, list)
        and bool(value)
        and all(isinstance(entry, str) for entry in value)
    )


def text_set_union(left: list[str], right: list[str]) -> list[str]:
    """Combine two sets in a stable order."""

    return sorted({*left, *right})


def combined_value(path: tuple[str, ...], left: Any, right: Any) -> Any | None:
    """Return the value that satisfies both sources, or None when there is none."""

    if left == right and type(left) is type(right):
        return left
    if is_text_set(left) and is_text_set(right):
        return text_set_union(left, right)
    direction = limit_direction(path)
    if direction is None or not is_number(left) or not is_number(right):
        return None
    if direction == "atLeast":
        return max(left, right)
    if path[-1] not in ZERO_IS_STRICTEST:
        left, right = left or right, right or left
    return min(left, right)
