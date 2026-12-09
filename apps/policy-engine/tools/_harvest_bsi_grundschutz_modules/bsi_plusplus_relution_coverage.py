"""Build the Grundschutz++ to Relution coverage artifact and its Markdown report.

Inputs are all tracked: the GS++ catalog, the curated capability map, BSI's IT-Grundschutz to
GS++ mapping collection, and the Relution template bundles. The curated map decides relevance;
this module resolves it against a bundle and fails closed on anything that does not exist there.
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from typing import Any

from .bsi_plusplus_catalog import (
    catalog_provenance,
    parse_grundschutz_plusplus_catalog,
)
from .bsi_source_core import BSI_DIR, GS_PLUSPLUS_CATALOG_PATH, REPO_ROOT

MAP_PATH = BSI_DIR / "bsi-grundschutz-plusplus-relution-map.json"
COVERAGE_PATH = BSI_DIR / "bsi-grundschutz-plusplus-relution-coverage.json"
ITGS_MAPPING_PATH = GS_PLUSPLUS_CATALOG_PATH.with_name("ITGS-to-GS++-mapping_collection.json")
REPORT_PATH = REPO_ROOT / "docs" / "BSI_GSPP_RELUTION_COVERAGE.md"
BUNDLE_PATH = REPO_ROOT / "data" / "relution-27.0.4" / "template-bundle.json"
# The editor still validates against this release; types missing from it need the newer server.
EDITOR_BUNDLE_PATH = REPO_ROOT / "data" / "relution-26.1.1" / "template-bundle.json"
MDM_RELEVANT = ("device-setting", "mdm-operation")
RELEVANCE = (*MDM_RELEVANT, "organizational", "infrastructure")
FITS = ("direct", "partial", "gap")


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf8"))


def validate_entry(control: dict[str, Any], entry: dict[str, Any], capabilities: dict[str, Any]) -> None:
    """Fail closed on a curated entry that is inconsistent with the catalog or the vocabulary."""
    problems = []
    if entry.get("id") != control["id"]:
        problems.append(f"curated id {entry.get('id')} names another control")
    if entry["relevance"] not in RELEVANCE:
        problems.append(f"unknown relevance {entry['relevance']}")
    elif entry["relevance"] not in MDM_RELEVANT:
        if any(key in entry for key in ("fit", "capabilities", "note")):
            problems.append("only MDM-relevant controls may carry fit, capabilities or note")
    else:
        unknown = [c for c in entry.get("capabilities", []) if c not in capabilities]
        if entry.get("fit") not in FITS:
            problems.append(f"unknown fit {entry.get('fit')}")
        elif (entry["fit"] == "gap") != (not entry.get("capabilities")):
            problems.append("only a gap may have no capabilities")
        if unknown:
            problems.append(f"unknown capabilities {unknown}")
        if not str(entry.get("note", "")).strip():
            problems.append("missing note")
    if problems:
        raise ValueError(f"{control['id']}: " + "; ".join(problems))


def kompendium_links(path: Path) -> dict[str, list[dict[str, str]]]:
    """Return IT-Grundschutz requirement links per GS++ control UUID from BSI's mapping."""
    links: dict[str, list[dict[str, str]]] = {}
    for mapping in read_json(path)["mapping-collection"]["mappings"]:
        for entry in mapping["maps"]:
            for target in entry.get("targets", []):
                uuid = next(
                    (p["value"] for p in target.get("props", []) if p["name"] == "oscal_uuid"),
                    None,
                )
                for source in entry.get("sources", []):
                    link = {"id": source["id-ref"], "relationship": entry["relationship"]}
                    if uuid is not None and link not in links.setdefault(uuid, []):
                        links[uuid].append(link)
    return links


def resolve_capabilities(
    capability_ids: list[str],
    capabilities: dict[str, Any],
    types: dict[str, Any],
    editor_types: set[str],
) -> dict[str, Any]:
    """Resolve capability ids to configuration types, device actions and platforms."""
    type_names = list(
        dict.fromkeys(t for c in capability_ids for t in capabilities[c]["configurationTypes"])
    )
    return {
        "configurationTypes": [
            {
                "type": name,
                "platforms": types[name]["platforms"],
                **({} if name in editor_types else {"requiresNewerServer": True}),
            }
            for name in type_names
        ],
        "deviceActions": list(
            dict.fromkeys(a for c in capability_ids for a in capabilities[c]["deviceActions"])
        ),
        "platforms": sorted({p for name in type_names for p in types[name]["platforms"]}),
    }


def build_coverage() -> dict[str, Any]:
    """Join catalog, curated map, BSI mapping and bundle into the coverage document."""
    systematics = parse_grundschutz_plusplus_catalog(GS_PLUSPLUS_CATALOG_PATH)["systematics"]
    curated, bundle = read_json(MAP_PATH), read_json(BUNDLE_PATH)
    editor_types = {t["type"] for t in read_json(EDITOR_BUNDLE_PATH)["configurationTypes"]}
    types = {t["type"]: t for t in bundle["configurationTypes"]}
    actions = set(bundle["schemas"]["ActionType"]["enum"])
    capabilities = curated["capabilities"]
    for key, capability in capabilities.items():
        unknown = [t for t in capability.get("configurationTypes", []) if t not in types]
        unknown += [a for a in capability.get("deviceActions", []) if a not in actions]
        if not {"label", "configurationTypes", "deviceActions"} <= set(capability):
            raise ValueError(f"Capability {key} lacks label, configurationTypes or deviceActions")
        if unknown:
            raise ValueError(f"Capability {key} names things Relution {bundle['serverVersion']} lacks: {unknown}")
    by_uuid = {entry["uuid"]: entry for entry in curated["controls"]}
    catalog_uuids = {control["uuid"] for control in systematics["controls"]}
    if len(by_uuid) != len(curated["controls"]) or len(catalog_uuids) != len(systematics["controls"]):
        raise ValueError("Duplicate or missing control UUIDs in the curated map or the catalog")
    if set(by_uuid) != catalog_uuids:
        raise ValueError(
            "Curated map and catalog disagree: "
            f"{len(catalog_uuids - set(by_uuid))} controls unclassified, "
            f"{len(set(by_uuid) - catalog_uuids)} classified controls no longer exist"
        )
    links = kompendium_links(ITGS_MAPPING_PATH)
    controls = []
    for control in systematics["controls"]:
        entry = by_uuid[control["uuid"]]
        validate_entry(control, entry, capabilities)
        record = {
            "id": control["id"],
            "uuid": control["uuid"],
            "parentId": control["parentId"],
            "title": control["title"],
            "practiceId": control["practiceId"],
            "modalVerb": control["modalVerb"],
            "securityLevel": control["securityLevel"],
            "targetObjectCategories": control["targetObjectCategories"],
            "statement": control["statement"],
            "relevance": entry["relevance"],
            "kompendiumRequirements": links.get(control["uuid"], []),
        }
        if entry["relevance"] in MDM_RELEVANT:
            record.update(
                {
                    "fit": entry["fit"],
                    "capabilities": entry["capabilities"],
                    "note": entry["note"],
                    "relution": resolve_capabilities(entry["capabilities"], capabilities, types, editor_types),
                }
            )
        controls.append(record)
    relevant = [c for c in controls if c["relevance"] in MDM_RELEVANT]
    return {
        "version": 1,
        "name": "BSI Grundschutz++ coverage by Relution",
        "catalog": {k: systematics["catalog"][k] for k in ("title", "version", "upstream")},
        "kompendiumMapping": {
            **catalog_provenance(ITGS_MAPPING_PATH),
            "status": "draft",
            "targetsOutsideCatalog": len(set(links) - catalog_uuids),
        },
        "relution": {
            "serverVersion": bundle["serverVersion"],
            "editorServerVersion": read_json(EDITOR_BUNDLE_PATH)["serverVersion"],
        },
        "summary": {
            "controls": len(controls),
            "byRelevance": dict(Counter(c["relevance"] for c in controls)),
            "byFit": dict(Counter(c["fit"] for c in relevant)),
            "relevantByModalVerb": dict(Counter(str(c["modalVerb"]) for c in relevant)),
            "relevantByPlatform": dict(
                sorted(Counter(p for c in relevant for p in c["relution"]["platforms"]).items())
            ),
            "controlsWithKompendiumLink": sum(1 for c in controls if c["kompendiumRequirements"]),
        },
        "capabilities": capabilities,
        "controls": controls,
    }


def cell(text: str) -> str:
    """Make free text safe inside a Markdown table cell."""
    return " ".join(text.split()).replace("|", "\\|")


def render_report(coverage: dict[str, Any]) -> str:
    """Render the coverage document as Markdown."""
    summary, controls = coverage["summary"], coverage["controls"]
    relevant = [c for c in controls if c["relevance"] in MDM_RELEVANT]
    upstream = coverage["catalog"]["upstream"] or {}
    lines = [
        "# Grundschutz++ coverage by Relution",
        "",
        "Generated by `tools/build_gspp_relution_coverage.py`; do not edit by hand. The judgments come",
        "from `example/bsi-references/bsi-grundschutz-plusplus-relution-map.json`.",
        "",
        f"- Catalog: {coverage['catalog']['title']}, version {coverage['catalog']['version']}"
        + (f", commit `{upstream['commit'][:10]}` of {upstream['repository']}" if upstream else ""),
        f"- Relution: {coverage['relution']['serverVersion']} "
        f"(the editor validates against {coverage['relution']['editorServerVersion']})",
        f"- IT-Grundschutz 2023 links: BSI's draft mapping collection, commit "
        f"`{coverage['kompendiumMapping']['commit'][:10]}`; "
        f"target controls missing from this catalog: {coverage['kompendiumMapping']['targetsOutsideCatalog']}.",
        "- A mapped control names the Relution configuration types that carry a suitable setting.",
        "  It does not set values: Grundschutz++ leaves thresholds to the institution.",
        "",
        "## Summary",
        "",
        "| Relevance | Controls |",
        "| --- | ---: |",
        *(f"| {key} | {summary['byRelevance'].get(key, 0)} |" for key in RELEVANCE),
        f"| **total** | {summary['controls']} |",
        "",
        f"Of the {len(relevant)} controls an MDM can act on, "
        + ", ".join(f"{summary['byFit'].get(fit, 0)} are {fit}" for fit in ("direct", "partial", "gap"))
        + ".",
        "*direct*: a setting implements the statement. *partial*: it implements the device-side part.",
        "*gap*: a device setting is asked for and Relution has none.",
        "",
        "| Platform | Controls with at least one configuration type |",
        "| --- | ---: |",
        *(f"| {platform} | {count} |" for platform, count in summary["relevantByPlatform"].items()),
        "",
        "## Controls an MDM can act on",
        "",
    ]
    for practice in dict.fromkeys(c["practiceId"] for c in relevant):
        lines += [f"### {practice}", "", "| Control | Modal verb | Fit | Capabilities | Relution |", "| --- | --- | --- | --- | --- |"]
        for control in (c for c in relevant if c["practiceId"] == practice):
            relution = control["relution"]
            names = [
                f"`{t['type']}`" + (" (new)" if t.get("requiresNewerServer") else "")
                for t in relution["configurationTypes"]
            ] + [f"action `{action}`" for action in relution["deviceActions"]]
            lines.append(
                f"| {control['id']} {cell(control['title'])} | {control['modalVerb']} | {control['fit']} "
                f"| {', '.join(control['capabilities']) or 'none'} | {', '.join(names) or cell(control['note'])} |"
            )
        lines.append("")
    newer = sorted(
        {t["type"] for c in relevant for t in c["relution"]["configurationTypes"] if t.get("requiresNewerServer")}
    )
    lines += [
        "## Configuration types that need the newer server",
        "",
        f"Used above but absent from {coverage['relution']['editorServerVersion']}: "
        + (", ".join(f"`{name}`" for name in newer) or "none")
        + ".",
        "",
        "## Notes on partial fits and gaps",
        "",
        *(f"- {c['id']} {c['title']}: {c['note']}" for c in relevant if c["fit"] != "direct"),
        "",
    ]
    return "\n".join(lines)


def main() -> None:
    """Write the coverage JSON and the Markdown report."""
    coverage = build_coverage()
    COVERAGE_PATH.write_text(json.dumps(coverage, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    REPORT_PATH.write_text(render_report(coverage), encoding="utf8")
    print(f"Wrote {COVERAGE_PATH.relative_to(REPO_ROOT)} and {REPORT_PATH.relative_to(REPO_ROOT)}")
    print(json.dumps(coverage["summary"], ensure_ascii=False))
