"""Command line of the question catalogue builder: build, --check, --self-test."""

import argparse
import json
import sys
from collections import Counter

from .devices import DEVICE_KINDS
from .inputs import ENGINE, OUTPUT, SERVER_RELEASE, load_inputs, schema_limits
from .links import add_value_parameters, detect_links, limit_parameters, normalize_limits, set_ask_in
from .overrides import apply_mapping_overrides, apply_overrides, check_bundles, check_records
from .records import build_records
from .selftest import self_test

CATALOGUE_TITLES = {
    "gspp": "Grundschutz++", "itgs": "IT-Grundschutz checklists and change documents", "cis": "CIS Benchmarks", "vendor": "Vendor guidance",
}
CATALOGUE_ORDER = ["gspp", "itgs", "cis", "vendor"]


def build(data, digests):
    """Return (catalogue dict, problems, groups)."""
    problems = []
    records, organizational = build_records(data)
    expected = {r["id"] for r in data["catalog"]["recommendations"]}
    expected |= {f'gspp:{c["uuid"]}' for c in data["gspp"]["controls"]}
    for missing in sorted(expected - {r["item"] for r in records}):
        problems.append(f"input item {missing} has no record")
    apply_mapping_overrides(records, data["overrides"])
    normalize_limits(records)
    groups = detect_links(records)
    add_value_parameters(records)
    set_ask_in(records)
    by_id = apply_overrides(records, data["overrides"], problems)
    limit_parameters(records, schema_limits(data["schema"]))
    bundles = sorted(data["overrides"].get("bundles", []), key=lambda b: b["id"])
    check_bundles(bundles, by_id, problems)
    check_records(records, problems)
    records.sort(key=lambda r: (CATALOGUE_ORDER.index(r["catalogue"]), r["item"]))
    titles = {}
    for c in data["cis"]:
        titles[c["benchmarkId"]] = c["benchmarkTitle"]
    version = data["catalog"]["artifactVersion"]
    catalogue = {
        "schemaVersion": 1, "generatedBy": "tools/build_question_catalog.py", "serverRelease": SERVER_RELEASE, "digests": digests,
        "catalogues": [
            {"id": c, "title": CATALOGUE_TITLES[c], "version": data["gspp"]["catalog"]["version"] if c == "gspp" else version}
            for c in CATALOGUE_ORDER
        ],
        "deviceKinds": [
            {"id": k, "label": label, "platform": plat, "benchmarks": [{"osVersion": v, "id": b, "title": titles[b]} for v, b in bms]}
            for k, label, plat, bms in DEVICE_KINDS
        ],
        "bundles": bundles, "items": records,
        "summary": {
            "items": len(records), "drafts": sum(r["draft"] for r in records),
            "byMapping": {s: sum(r["mapping"] == s for r in records) for s in ("verified", "exact", "candidate", "none")},
            "organizationalControls": organizational,
        },
    }
    return catalogue, problems, groups


def report(cat, groups):
    items = cat["items"]
    by_id = {r["item"]: r for r in items}
    bad = sum(any(by_id[i].get("linkState") in ("differ", "contradict") for i in g) for g in groups)
    lines = [f"items {cat['summary']['items']}, drafts {cat['summary']['drafts']}"]
    for label, counter in (
        ("mapping", cat["summary"]["byMapping"]), ("kind", Counter(r["kind"] for r in items)),
        ("catalogue", Counter(r["catalogue"] for r in items)), ("askIn", Counter(r["askIn"] for r in items)),
        ("device kind", Counter(k for r in items for k in r["kinds"])),
    ):
        lines.append(f"by {label}: " + ", ".join(f"{k} {v}" for k, v in sorted(counter.items())))
    lines.append(f"link groups {len(groups)}, differ or contradict {bad}; bundles {len(cat['bundles'])}")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Build the policy wizard question catalogue.")
    ap.add_argument("--check", action="store_true", help="write nothing; exit 1 when the file on disk differs")
    ap.add_argument("--self-test", action="store_true", help="run the self-check only")
    args = ap.parse_args(argv)
    self_test()
    if args.self_test:
        print("self-test ok")
        return 0
    data, digests = load_inputs()
    cat, problems, groups = build(data, digests)
    if problems:
        print("question catalogue gate failed:", file=sys.stderr)
        for p in problems:
            print(f"- {p}", file=sys.stderr)
        return 1
    text = json.dumps(cat, ensure_ascii=False, indent=1) + "\n"
    out = ENGINE / OUTPUT
    print(report(cat, groups))
    if args.check:
        if not out.exists() or out.read_text(encoding="utf-8") != text:
            print(f"{OUTPUT} is out of date", file=sys.stderr)
            return 1
        return 0
    out.write_text(text, encoding="utf-8")
    return 0
