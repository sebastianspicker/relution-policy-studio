#!/usr/bin/env python3
"""Build a derived Intune Windows MDM baseline JSON from a saved reference page."""

import argparse
import importlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True


def main() -> None:
    """Extract one baseline version from saved HTML into a derived JSON file."""

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, help="Saved Intune reference page HTML.")
    parser.add_argument("version", help="Baseline version, for example 26H2.")
    parser.add_argument("output", type=Path, help="Derived JSON file to write.")
    parser.add_argument(
        "--previous",
        type=Path,
        help="Earlier derived file; its rows keep their positions so ids stay stable.",
    )
    args = parser.parse_args()
    extractor = importlib.import_module(
        "_harvest_vendor_guidance_modules.vendor_intune_baseline_extractor"
    )
    text = importlib.import_module("_harvest_vendor_guidance_modules.vendor_mapping_text")
    rows = extractor.extract_intune_baseline(args.html, args.version)
    if args.previous is not None:
        previous = json.loads(args.previous.read_text(encoding="utf8"))
        rows = extractor.keep_previous_order(rows, previous)
    text.write_json(args.output, rows)
    print(f"{len(rows)} rows -> {args.output}")


if __name__ == "__main__":
    main()
