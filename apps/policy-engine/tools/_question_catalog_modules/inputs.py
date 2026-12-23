"""Input files of the question catalogue builder."""

import json
from pathlib import Path

from .text import sha256_text

ENGINE = Path(__file__).resolve().parents[2]
COVERAGE = "example/recommendation-coverage"
SERVER_RELEASE = "27.0.4"
INPUTS = {
    "catalog": f"{COVERAGE}/assurance-catalog.json",
    "cis": "example/cis-references/cis-recommendations.json",
    "gspp": "example/bsi-references/bsi-grundschutz-plusplus-relution-coverage.json",
    "presets": f"{COVERAGE}/assurance-presets.json",
    "schema": f"data/relution-{SERVER_RELEASE}/template-bundle.json",
}
OVERRIDES = f"{COVERAGE}/question-overrides"
OUTPUT = f"{COVERAGE}/question-catalog.json"


def load_inputs(root=ENGINE):
    """Parsed inputs plus the sha256 of every input file, keyed by relative path."""
    data, digests = {}, {}
    for key, rel in INPUTS.items():
        raw = (root / rel).read_bytes()
        digests[rel] = sha256_text(raw.decode("utf-8"))
        data[key] = json.loads(raw)
    # One override file per platform or topic, so they can be curated side by side; an item belongs to one file.
    merged = {"schemaVersion": 1, "items": {}, "bundles": []}
    for path in sorted((root / OVERRIDES).glob("*.json")):
        raw = path.read_bytes()
        digests[f"{OVERRIDES}/{path.name}"] = sha256_text(raw.decode("utf-8"))
        part = json.loads(raw)
        for item, override in part.get("items", {}).items():
            if item in merged["items"]:
                raise SystemExit(f"{path.name}: {item} is already overridden in another file")
            merged["items"][item] = override
        merged["bundles"] += part.get("bundles", [])
    data["overrides"] = merged
    return data, dict(sorted(digests.items()))


def schema_limits(bundle):
    """Return a lookup (configuration type, JSON pointer) -> {"minimum": …, "maximum": …} in the Relution schema."""
    schemas = bundle["schemas"]
    names = {t["type"]: t["schemaName"] for t in bundle["configurationTypes"]}

    def resolved(node):
        return schemas[node["$ref"].rsplit("/", 1)[-1]] if "$ref" in node else node

    def child(node, key):
        node = resolved(node)
        found = node.get("properties", {}).get(key)
        for part in [] if found else node.get("allOf", []):
            found = found or child(part, key)
        return found

    def limits(target, path):
        node = schemas.get(names.get(target))
        for key in path.strip("/").split("/"):
            node = None if node is None else resolved(node).get("items") if key.isdigit() else child(node, key)
        return {k: v for k, v in resolved(node).items() if k in ("minimum", "maximum")} if node else {}

    return limits
