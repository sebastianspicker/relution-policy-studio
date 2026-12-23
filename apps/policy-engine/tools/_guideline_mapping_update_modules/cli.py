"""CLI parsing and orchestration for guideline mapping updates."""

from __future__ import annotations

import argparse

from .contracts import (
    EXPECTED_UPDATE_ARTIFACT_PATHS,
    REPO_ROOT,
    SUPPORTED_SOURCES,
    selected_sources,
)
from .workflow import (
    rebuild_sources_offline,
    refresh_sources,
    run_build_relution_import_artifacts,
    verify_expected_outputs,
)


def build_parser() -> argparse.ArgumentParser:
    """Build the stable command-line parser."""

    parser = argparse.ArgumentParser(
        description="Refresh or rebuild guideline mapping drift artifacts."
    )
    parser.add_argument(
        "--source",
        choices=(*SUPPORTED_SOURCES, "all"),
        default="all",
        help="Guideline source to process.",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--offline", action="store_true", help="Use checked-in downloads and manifests."
    )
    mode.add_argument(
        "--refresh",
        action="store_true",
        help="Refresh sources where the existing harvester supports it.",
    )
    return parser


def main() -> None:
    """Run the guideline mapping refresh wrapper from CLI arguments."""

    args = build_parser().parse_args()
    sources = selected_sources(args.source)
    if args.refresh:
        refresh_sources(sources)
    else:
        rebuild_sources_offline(sources)

    run_build_relution_import_artifacts(sources)
    verify_expected_outputs()
    for output_path in EXPECTED_UPDATE_ARTIFACT_PATHS:
        print(f"Wrote {output_path.relative_to(REPO_ROOT)}")
