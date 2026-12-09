"""Curated overrides and bundles, merged over the generated drafts, and the builder's gate."""

import copy

from .records import answers_for
from .text import MODE_ORDER, recommended_levels

REPLACEABLE = {
    "question", "asks", "why", "effect", "askIn", "answers", "recommended", "needs", "checks", "sourceText", "parameter", "sets", "mapping",
    "constraints", "defaultMeets", "attest",
}


def apply_overrides(records, overrides, problems):
    by_id = {r["item"]: r for r in records}
    for item, ov in sorted(overrides.get("items", {}).items()):
        rec = by_id.get(item)
        if rec is None:
            problems.append(f"override names unknown item {item}")
            continue
        if ov.get("pin") != rec["source"]["digest"]:
            problems.append(f"override pin of {item} no longer equals source.digest")
        for key in sorted(set(ov) - REPLACEABLE - {"pin"}):
            problems.append(f"override of {item} has unsupported field {key}")
        if MODE_ORDER.get(ov.get("askIn", rec["askIn"]), 9) > MODE_ORDER[rec["askIn"]]:
            problems.append(f"override of {item} moves askIn from {rec['askIn']} to the longer mode {ov['askIn']}")
            continue
        _merge(rec, ov)
    return by_id


def apply_mapping_overrides(records, overrides):
    """Confirmed mappings go in before link detection, so verified items link like exact ones."""
    by_id = {r["item"]: r for r in records}
    for item, ov in overrides.get("items", {}).items():
        rec = by_id.get(item)
        if rec is not None and ov.get("attest"):
            # No setting can do it on any platform (group policy only, a procedure, another team's system).
            rec["kind"], rec["mapping"] = "attestation", "none"
            rec["answers"] = answers_for("attestation", "", None)
            rec["recommended"] = recommended_levels("attestation", rec["strength"], False)
            rec.pop("constraints", None)
            continue
        if rec is None or "sets" not in ov:
            continue
        rec["kind"], rec["mapping"] = "setting", ov.get("mapping", "verified")
        if rec["answers"][0]["id"] != "comply":
            rec["answers"] = [{"id": "comply", "label": "Comply"}, {"id": "deviate", "label": "Keep it different", "needsReason": True}]
            rec["recommended"] = recommended_levels("setting", rec["strength"], False)
        rec["answers"][0]["sets"] = copy.deepcopy(ov["sets"])
        # Without stated constraints every field the sets write is an exact one, except the payload switch.
        rec["constraints"] = copy.deepcopy(ov.get("constraints")) or [
            {"path": f"/{key}", "operator": "equals", "value": value, "strength": {"comparison": "exact", "strongerDirection": "not-defined"}}
            for s in ov["sets"] for key, value in s["values"].items() if key != "enabled"
        ]


def _merge(rec, ov):
    if "answers" in ov:
        old = {a["id"]: a for a in rec["answers"]}
        rec["answers"] = [{**old.get(a["id"], {}), **a} for a in ov["answers"]]
    if "sets" in ov:
        for a in rec["answers"]:
            if a["id"] == "comply":
                a["sets"] = copy.deepcopy(ov["sets"])
    for key in ("question", "asks", "why", "effect", "askIn", "recommended", "needs", "checks", "sourceText", "parameter", "mapping", "defaultMeets"):
        if key in ov:
            rec[key] = copy.deepcopy(ov[key])
    if "question" in ov:
        rec["draft"] = False


def check_records(records, problems):
    for rec in records:
        ids = {a["id"] for a in rec["answers"]}
        if not ids:
            problems.append(f"{rec['item']} has no answer options")
        for level, aid in rec["recommended"].items():
            if aid not in ids:
                problems.append(f"{rec['item']} recommends {aid} at {level}, which is not one of its answers")


def check_bundles(bundles, by_id, problems):
    for b in bundles:
        member_ids = {m for m in b["items"] if m in by_id}
        for m in b["items"]:
            if m not in by_id:
                problems.append(f"bundle {b['id']} names unknown item {m}")
        answer_ids = {a["id"] for a in b["answers"]}
        for level, aid in b["recommended"].items():
            if aid not in answer_ids:
                problems.append(f"bundle {b['id']} recommends {aid} at {level}, which is not one of its answers")
        for a in b["answers"]:
            applied = {m: a["apply"] for m in member_ids} | {m: v for m, v in a.get("applyPer", {}).items()}
            for m, aid in applied.items():
                if m not in member_ids:
                    problems.append(f"bundle {b['id']} answer {a['id']} applies to {m}, which is not a member")
                elif aid not in {x["id"] for x in by_id[m]["answers"]}:
                    problems.append(f"bundle {b['id']} answer {a['id']} gives {m} the unknown answer {aid}")
