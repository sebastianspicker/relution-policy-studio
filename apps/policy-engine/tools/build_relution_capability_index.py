#!/usr/bin/env python3
"""Render a Markdown index of Relution features and settings from a template bundle.

    python3 tools/build_relution_capability_index.py data/relution-27.0.4/template-bundle.json \
        --baseline data/relution-26.1.1/template-bundle.json \
        --openapi /path/to/BOOT-INF/classes/openapi.json --out docs/RELUTION_CAPABILITY_INDEX.md

`--baseline` adds the "what changed" section and the **new** markers; `--openapi` (the file inside
relution-exec.jar, which the bundle does not keep) adds the REST API area table.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

# Enum schemas that describe server capabilities rather than policy settings.
CAPABILITY_ENUMS = {
    "ActionType": "Device actions",
    "ComplianceViolationType": "Compliance violation types",
    "PreviewFeature": "Preview features",
    "FeatureFlag": "Feature flags",
}
HTTP_METHODS = {"get", "post", "put", "delete", "patch", "head", "options"}


def load(path: str) -> dict:
    return json.loads(Path(path).read_text(encoding="utf8"))


def load_bundle(path: str) -> dict:
    """Load a bundle with per-type platforms and enrollment types in enum order (reflection yields set order)."""
    bundle = load(path)
    for template in bundle["configurationTypes"]:
        for key in ("platforms", "enrollmentTypes"):
            template[key] = sorted(template[key], key=bundle[key].index)
    return bundle


def code_list(values) -> str:
    return ", ".join(f"`{value}`" for value in values) or "none"


def marked(values, known) -> str:
    """Code-format values, flagging the ones absent from `known` (None: no baseline, flag nothing)."""
    if known is None:
        return code_list(values)
    return ", ".join(f"`{v}`" if v in known else f"**`{v}` (new)**" for v in values) or "none"


def enum_values(bundle: dict, schema: str) -> list[str]:
    return bundle["schemas"].get(schema, {}).get("enum", [])


def paths(template: dict) -> set[str]:
    return {field["path"] for field in template["fields"]}


def shared_paths(bundle: dict) -> set[str]:
    return set.intersection(*(paths(t) for t in bundle["configurationTypes"]))


def property_names(bundle: dict) -> set[str]:
    return {prop["name"] for prop in bundle["springConfigurationMetadata"]["properties"]}


def counts(bundle: dict) -> dict[str, int]:
    types = bundle["configurationTypes"]
    return {
        "Platforms": len(bundle["platforms"]),
        "Enrollment types": len(bundle["enrollmentTypes"]),
        "Policy configuration types": len(types),
        "Policy settings (fields)": sum(len(t["fields"]) for t in types),
        **{label: len(enum_values(bundle, schema)) for schema, label in CAPABILITY_ENUMS.items()},
        "Server configuration properties": len(property_names(bundle)),
        "OpenAPI schemas": len(bundle["schemas"]),
    }


def setting_line(field: dict, is_new: bool) -> str:
    kind = f"array<{field['itemKind']}>" if field["kind"] == "array" and field.get("itemKind") else field["kind"]
    enum = f": {code_list(field['enumValues'])}" if field["enumValues"] else ""
    flags = "".join(flag for flag, on in ((" required", field["required"]), (" **(new)**", is_new)) if on)
    return f"- `{field['path']}` {kind}{flags}{enum}"


def changes(bundle: dict, baseline: dict, common: set[str]) -> list[str]:
    types, old_version = bundle["configurationTypes"], baseline["serverVersion"]
    old_types = {t["type"]: t for t in baseline["configurationTypes"]}
    added = [t for t in types if t["type"] not in old_types]
    out = [f"## Changes since {old_version}", ""]
    for label, key in (("New platforms", "platforms"), ("New enrollment types", "enrollmentTypes")):
        out.append(f"- {label}: {code_list(v for v in bundle[key] if v not in baseline[key])}")
    out.append(f"- Removed configuration types: {code_list(sorted(set(old_types) - {t['type'] for t in types}))}")
    out.append(f"- New settings shared by every configuration type: {code_list(sorted(common - shared_paths(baseline)))}")
    for schema, label in CAPABILITY_ENUMS.items():
        new, old = enum_values(bundle, schema), enum_values(baseline, schema)
        out.append(f"- {label}: added {code_list(v for v in new if v not in old)}; "
                   f"removed {code_list(v for v in old if v not in new)}")
    names, old_names = property_names(bundle), property_names(baseline)
    out.append(f"- Server configuration properties: {len(names - old_names)} added, {len(old_names - names)} removed "
               f"({code_list(sorted(old_names - names))})")
    out += ["", f"### New configuration types ({len(added)})", "", "| Type | Platforms | Settings |", "| --- | --- | ---: |"]
    out += [f"| `{t['type']}` | {', '.join(t['platforms'])} | {len(t['fields'])} |" for t in added]
    out += ["", "### Changed availability or settings", "", "Shared settings are not counted.", "",
            "| Type | Enrollment types added | Enrollment types removed | Settings added | Settings removed |",
            "| --- | --- | --- | ---: | ---: |"]
    for t in types:
        old = old_types.get(t["type"])
        if old is None:
            continue
        gained, lost = paths(t) - paths(old) - common, paths(old) - paths(t)
        enrol_added = [e for e in t["enrollmentTypes"] if e not in old["enrollmentTypes"]]
        enrol_removed = [e for e in old["enrollmentTypes"] if e not in t["enrollmentTypes"]]
        if enrol_added or enrol_removed or gained or lost:
            out.append(f"| `{t['type']}` | {code_list(enrol_added)} | {code_list(enrol_removed)} | {len(gained)} | {len(lost)} |")
    return out + [""]


def render(bundle: dict, baseline: dict | None, openapi: dict | None) -> str:
    types, version = bundle["configurationTypes"], bundle["serverVersion"]
    common = shared_paths(bundle)
    # None without a baseline, so nothing is flagged as new.
    old_types = None if baseline is None else {t["type"]: t for t in baseline["configurationTypes"]}
    old_version = None if baseline is None else baseline["serverVersion"]
    out = [
        f"# Relution {version} capability index",
        "",
        "Generated by `tools/build_relution_capability_index.py`; do not edit by hand.",
        "",
        f"- Source: `{bundle.get('sourceImageDigest') or bundle['sourceImage']}`, bundle generated {bundle['generatedAt']}",
        "- This lists what the server release ships. A tenant's licence, permissions, preview-feature",
        "  switches and enrolled platforms decide what is usable there.",
        "",
        "## Summary",
        "",
    ]
    old_counts = None if baseline is None else counts(baseline)
    out += [f"| | {version} |" + ("" if baseline is None else f" {old_version} |"),
            "| --- | ---: |" + ("" if baseline is None else " ---: |")]
    out += [f"| {label} | {count} |" + ("" if old_counts is None else f" {old_counts[label]} |")
            for label, count in counts(bundle).items()]
    out.append("")
    if baseline is not None:
        out += changes(bundle, baseline, common)

    out += ["## Platforms", "", "Policy configuration types available per platform.", ""]
    for platform in bundle["platforms"]:
        names = [t["type"] for t in types if platform in t["platforms"]]
        new = "" if baseline is None or platform in baseline["platforms"] else " (new)"
        out += [f"### {platform}{new} ({len(names)})", "", marked(names, old_types), ""]
    out += ["## Enrollment types", "", marked(bundle["enrollmentTypes"], baseline and baseline["enrollmentTypes"]), ""]

    out += ["## Policy configuration types", "",
            f"Every type also has the shared settings {code_list(sorted(common))}; they are not repeated below.",
            "*multi* types may occur several times in one policy, *hidden* types are not offered in the portal.", ""]
    listed = 0
    for t in types:
        old = None if old_types is None else old_types.get(t["type"])
        fields = [f for f in t["fields"] if f["path"] not in common]
        listed += len(fields)
        tags = [", ".join(t["platforms"]), "multi" if t["multiConfig"] else "single", f"{len(fields)} settings"]
        tags += ["hidden"] if t["portalHidden"] else []
        tags += ["new"] if old_types is not None and old is None else []
        out += ["<details>", f"<summary><code>{t['type']}</code> — {' · '.join(tags)}</summary>", "",
                f"Enrollment types: {code_list(t['enrollmentTypes'])}", ""]
        out += [setting_line(f, old is not None and f["path"] not in paths(old)) for f in fields]
        if old is not None and paths(old) - paths(t):
            out += ["", f"Removed since {old_version}: {code_list(sorted(paths(old) - paths(t)))}"]
        out += ["", "</details>", ""]
    assert listed + len(common) * len(types) == sum(len(t["fields"]) for t in types), "settings were dropped"

    for schema, label in CAPABILITY_ENUMS.items():
        out += [f"## {label}", "", marked(enum_values(bundle, schema), baseline and enum_values(baseline, schema)), ""]

    old_properties = None if baseline is None else property_names(baseline)
    out += ["## Server configuration properties", "", "Keys accepted in `application.yml`, grouped by prefix.", ""]
    groups: dict[str, list[dict]] = {}
    for prop in sorted(bundle["springConfigurationMetadata"]["properties"], key=lambda p: p["name"]):
        groups.setdefault(".".join(prop["name"].split(".")[:2]), []).append(prop)
    for prefix, props in groups.items():
        out += ["<details>", f"<summary><code>{prefix}</code> — {len(props)} properties</summary>", ""]
        for prop in props:
            default = f" (default `{prop['defaultValue']}`)" if "defaultValue" in prop else ""
            new = " **(new)**" if old_properties is not None and prop["name"] not in old_properties else ""
            out.append(f"- `{prop['name']}`{default}{new}")
        out += ["", "</details>", ""]

    if openapi is not None:
        operations = Counter(tag for item in openapi["paths"].values() for method, op in item.items()
                             if method in HTTP_METHODS for tag in op.get("tags", ["(untagged)"]))
        out += ["## REST API areas", "",
                f"{sum(operations.values())} operations on {len(openapi['paths'])} paths, by OpenAPI tag.", "",
                "| Area | Operations |", "| --- | ---: |"]
        out += [f"| `{tag}` | {count} |" for tag, count in sorted(operations.items())]
        out.append("")
    return "\n".join(out)


def main() -> None:
    parser = argparse.ArgumentParser(description="Render a Markdown index of Relution features and settings.")
    parser.add_argument("bundle")
    parser.add_argument("--baseline")
    parser.add_argument("--openapi")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    baseline = None if args.baseline is None else load_bundle(args.baseline)
    openapi = None if args.openapi is None else load(args.openapi)
    Path(args.out).write_text(render(load_bundle(args.bundle), baseline, openapi), encoding="utf8")


if __name__ == "__main__":
    main()
