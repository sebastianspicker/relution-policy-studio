"""Draft question records from the assurance catalogue and the Grundschutz++ coverage."""

from .devices import PLATFORM_KINDS, cis_kinds, predicate_kinds
from .text import (
    bsi_strength, cis_strength, default_meets, first_sentence, gspp_strength, is_supervised_row,
    recommended_levels, rewrite_title, sha256_text,
)

GSPP_RELEVANT = ("device-setting", "mdm-operation")
INSTITUTION_RELEVANT = ("organizational", "infrastructure")
ATTESTATION = [
    ("in-place", "In place", False),
    ("planned", "Planned", False),
    ("not-in-place", "Not in place", True),
    ("not-relevant", "Not relevant", True),
]
NO_IMPACT = "Nothing changes that people on the device would notice."
NO_RISK = "The risk named above stays open."


def answers_for(kind, comply_label, sets):
    if kind == "attestation":
        out = []
        for aid, label, reason in ATTESTATION:
            out.append({"id": aid, "label": label, **({"needsReason": True} if reason else {})})
        return out
    comply = {"id": "comply", "label": comply_label}
    if sets:
        comply["sets"] = sets
    return [comply, {"id": "deviate", "label": "Keep it different", "needsReason": True}]


def _record(item, catalogue, ref, section, kinds, strength, state, question, asks, why, effect, answers, essential, source, **extra):
    kind = "attestation" if state == "none" else "setting"
    rec = {"item": item, "catalogue": catalogue, "ref": ref, "section": section, "kinds": kinds}
    if "benchmark" in extra:
        rec["benchmark"] = extra.pop("benchmark")
    rec.update({
        "strength": strength, "kind": kind, "askIn": "detailed", "question": question, "asks": asks,
        "why": why, "effect": effect,
    })
    if "sourceText" in extra:
        rec["sourceText"] = extra.pop("sourceText")
    rec.update({
        "answers": answers, "recommended": recommended_levels(kind, strength, essential),
        "sameAs": [], "needs": [], "mapping": state,
    })
    if extra.get("constraints"):
        rec["constraints"] = extra["constraints"]
    if extra.get("defaultMeets"):
        rec["defaultMeets"] = True
    rec.update({"draft": True, "source": source})
    return rec


def _state(rec):
    if rec["disposition"] == "supported" and rec.get("mapping"):
        return "exact"
    return "candidate" if rec["disposition"] == "candidate" else "none"


def _sets(rec, state):
    if state != "exact":
        return None
    m = rec["mapping"]
    return [{"family": m["family"], "target": m["target"], "values": m["values"]}]


def _cis_or_vendor(rec, cis, essential, sources, catalog_version):
    state = _state(rec)
    question, asks, label = rewrite_title(rec["title"])
    why = first_sentence(rec["rationale"]) or "The source gives no reason."
    effect = {"comply": first_sentence(rec["impact"]) or NO_IMPACT, "deviate": NO_RISK}
    if cis:
        c = cis[rec["sourceRecommendationId"]]
        ref = c["recommendationId"]
        section = ref.rsplit(".", 1)[0] if "." in ref else ref
        kinds = cis_kinds(c["benchmarkId"], is_supervised_row(c["profileApplicability"]))
        extra = {"defaultMeets": default_meets(c.get("defaultValue"), c.get("recommendedValue"))}
        if c["benchmarkId"] != "cis-microsoft-defender-antivirus-1-0-0":
            extra["benchmark"] = c["benchmarkId"]
        strength, catalogue, version = cis_strength(c["profileApplicability"]), "cis", c["benchmarkVersion"]
    else:
        ref = rec["sourceRecommendationId"]
        section = rec["sourceId"].split(":", 1)[1]
        kinds = predicate_kinds(rec["platform"], rec["applicability"]["predicates"])
        extra = {}
        strength, catalogue = "vendor", "vendor"
        version = sources.get(rec["sourceId"]) or catalog_version
    extra["constraints"] = rec["constraints"] if state == "exact" else None
    sets = _sets(rec, state)
    return _record(
        rec["id"], catalogue, ref, section, kinds, strength, state, question, asks, why, effect,
        answers_for("setting" if state != "none" else "attestation", label, sets), rec["id"] in essential,
        {"digest": sha256_text(f'{rec["title"]}\n{rec["rationale"] or ""}'), "version": version}, **extra,
    )


def _bsi(rec, essential, sources, catalog_version):
    state = _state(rec)
    ref = rec["sourceRecommendationId"]
    why = (rec["dispositionReasons"] or [rec["title"]])[0]
    effect = {"comply": "The device configuration follows this requirement.", "deviate": "This requirement stays unmet and the score shows it."}
    return _record(
        rec["id"], "itgs", ref, ref.rsplit("-", 1)[0], predicate_kinds(rec["platform"], rec["applicability"]["predicates"]),
        bsi_strength(rec["requirementStrength"]), state, f'Do these devices meet {ref} "{rec["title"]}"?', rec["title"], why,
        effect, answers_for("setting" if state != "none" else "attestation", "Comply", _sets(rec, state)), rec["id"] in essential,
        {"digest": sha256_text(f'{rec["title"]}\n{rec["rationale"] or ""}'), "version": sources.get(rec["sourceId"]) or catalog_version},
        sourceText=rec["rationale"] or rec["title"], constraints=rec["constraints"] if state == "exact" else None,
    )


def _gspp(ctl, version):
    state = "candidate" if ctl["relevance"] == "device-setting" else "none"
    kinds = sorted({k for p in ctl["relution"]["platforms"] for k in PLATFORM_KINDS.get(p, [])})
    ref = ctl["id"]
    effect = {"comply": "The device configuration follows this control.", "deviate": "This control stays unmet and the score shows it."}
    return _record(
        f'gspp:{ctl["uuid"]}', "gspp", ref, ref.rsplit(".", 1)[0] if "." in ref else ctl["practiceId"], kinds,
        gspp_strength(ctl["modalVerb"]), state, f'Do these devices meet {ref} "{ctl["title"]}"?', ctl["title"],
        ctl.get("note") or ctl["title"], effect, answers_for("setting" if state == "candidate" else "attestation", "Comply", None),
        False, {"digest": sha256_text(f'{ctl["title"]}\n{ctl["statement"]}'), "version": version}, sourceText=ctl["statement"],
    )


def _institution(ctl, version):
    ref = ctl["id"]
    effect = {"comply": "The institution meets this control.", "deviate": "This control stays unmet and the score shows it."}
    return _record(
        f'gspp:{ctl["uuid"]}', "gspp", ref, ref.rsplit(".", 1)[0] if "." in ref else ctl["practiceId"], ["institution"],
        gspp_strength(ctl["modalVerb"]), "none", f'Does your institution meet {ref} "{ctl["title"]}"?', ctl["title"],
        ctl.get("note") or "Organizational control: no device setting can meet it.", effect, answers_for("attestation", "", None),
        False, {"digest": sha256_text(f'{ctl["title"]}\n{ctl["statement"]}'), "version": version}, sourceText=ctl["statement"],
    )


def build_records(data):
    catalog = data["catalog"]
    cis = {c["id"]: c for c in data["cis"]}
    essential = {
        s["recommendationId"] for p in data["presets"]["presets"] if p["id"] == "essential" for s in p["selections"]
    }
    sources = {s["sourceId"]: s.get("edition") or s.get("publicationDate") for s in catalog["sources"]}
    version = catalog["artifactVersion"]
    items = []
    for rec in catalog["recommendations"]:
        if rec["sourceFamily"] == "cis":
            items.append(_cis_or_vendor(rec, cis, essential, sources, version))
        elif rec["sourceFamily"] == "vendor":
            items.append(_cis_or_vendor(rec, None, essential, sources, version))
        else:
            items.append(_bsi(rec, essential, sources, version))
    controls = data["gspp"]["controls"]
    gspp_version = data["gspp"]["catalog"]["version"]
    items += [_gspp(c, gspp_version) for c in controls if c["relevance"] in GSPP_RELEVANT]
    items += [_institution(c, gspp_version) for c in controls if c["relevance"] in INSTITUTION_RELEVANT]
    organizational = sum(1 for c in controls if c["relevance"] in INSTITUTION_RELEVANT)
    return items, organizational
