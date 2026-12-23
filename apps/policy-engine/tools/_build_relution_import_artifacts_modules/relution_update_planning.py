"""Cohesive implementation stage 4 for relution_mapping_updates."""

from typing import Any

from .artifact_paths import PLATFORM_ORDER
from .mapping_update_confidence import required_action_for_confidence_tier


def build_relution_mapping_update_plan_rows(
    change_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Convert changed mapping rows into manual or safe-update plan rows."""
    from .relution_update_identity import (
        candidate_reference_ids_from_snapshot,
        relution_mapping_update_reason,
    )
    rows: list[dict[str, Any]] = []
    for change_row in change_rows:
        classification = str(change_row.get("changeClassification", "unchanged"))
        if classification == "unchanged":
            continue
        confidence_tier = relution_mapping_confidence_tier(change_row)
        rows.append(
            {
                "source": str(change_row.get("source", "")),
                "recommendationId": str(change_row.get("recommendationId", "")),
                "globalRecommendationId": str(
                    change_row.get("globalRecommendationId", "")
                ),
                "platform": str(change_row.get("platform", "")),
                "language": str(change_row.get("language", "")),
                "changeClassification": classification,
                "currentMappingStatus": str(change_row.get("currentMappingStatus", "")),
                "previousMappingStatus": str(
                    change_row.get("previousMappingStatus", "")
                ),
                "confidenceTier": confidence_tier,
                "requiredAction": required_action_for_confidence_tier(confidence_tier),
                "exactMappingIds": [
                    str(value)
                    for value in change_row.get("exactMappingIds", [])
                    if isinstance(value, str)
                ],
                "candidateReferenceIds": candidate_reference_ids_from_snapshot(
                    change_row
                ),
                "proposedPatch": None,
                "reason": relution_mapping_update_reason(
                    classification, confidence_tier
                ),
            }
        )
    rows.sort(
        key=lambda row: (
            row["source"],
            PLATFORM_ORDER.get(row["platform"], 99),
            row["platform"],
            row["recommendationId"],
        )
    )
    return rows

def relution_mapping_confidence_tier(change_row: dict[str, Any]) -> str:
    """Assign the review tier that controls whether a row can be applied safely."""
    classification = str(change_row.get("changeClassification", "unchanged"))
    if classification in {"semantic-only", "evidence-only"}:
        return "safe-retain"
    if (
        classification == "status-changed"
        and change_row.get("currentMappingStatus") == "parameterized"
    ):
        return "parameter-needed"
    if classification in {"removed-recommendation", "new-recommendation"}:
        return "gap-or-parser-work"
    return "manual-ledger-needed"
