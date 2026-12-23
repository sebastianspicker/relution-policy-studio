"""Cohesive implementation stage 4 for manual_mapping_promotions."""

from typing import Any

from .mapping_exact_targets import mapping_with_target


MANUAL_COMPATIBILITY = "manual-reviewed"
PROMOTION_NOTE = "Exact mapping promoted by validated manual mapping ledger."


def without_promotions(raw_mapping: dict[str, Any]) -> dict[str, Any]:
    """Return the mapping as it was before an earlier run merged the ledger into the catalogue."""

    if "statusBeforePromotion" not in raw_mapping:
        return raw_mapping
    restored = {**raw_mapping, "status": raw_mapping["statusBeforePromotion"]}
    del restored["statusBeforePromotion"]
    restored["rulesetMappings"] = [
        mapping
        for mapping in raw_mapping.get("rulesetMappings", [])
        if mapping.get("match", {}).get("valueCompatibility") != MANUAL_COMPATIBILITY
    ]
    restored["notes"] = [
        note for note in raw_mapping.get("notes", []) if note != PROMOTION_NOTE
    ]
    return restored


def manual_promotion_ruleset_mapping(entry: dict[str, Any]) -> dict[str, Any] | None:
    """Convert one validated manual promotion entry to a ruleset mapping."""

    raw_mapping = entry.get("mapping")
    if not isinstance(raw_mapping, dict):
        return None
    kind = raw_mapping.get("kind")
    target = raw_mapping.get("target")
    values = raw_mapping.get("values")
    if (
        not isinstance(kind, str)
        or not isinstance(target, str)
        or not isinstance(values, dict)
    ):
        return None
    mapping = mapping_with_target(kind, target, values, allow_default=False)
    if mapping is None:
        return None
    mapping["match"] = {
        "score": 100,
        "matchedTerms": [
            str(value)
            for value in entry.get("evidenceRefs", [])
            if isinstance(value, str)
        ],
        "valueCompatibility": MANUAL_COMPATIBILITY,
        "reason": str(entry.get("reviewerNote", "Manual mapping promotion.")),
    }
    if isinstance(raw_mapping.get("constraints"), list):
        mapping["constraints"] = [
            dict(value)
            for value in raw_mapping["constraints"]
            if isinstance(value, dict)
        ]
    return mapping

