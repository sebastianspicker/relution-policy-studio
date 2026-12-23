"""Vendor guidance recommendation and artifact-generation pipeline."""

from __future__ import annotations

import shutil
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from _build_relution_import_artifacts_modules.manual_mapping_promotion_storage import (
    manual_promotions_by_recommendation,
)
from _build_relution_import_artifacts_modules.orchestration import (
    build_source_artifacts,
    check_manual_promotions,
)
from _build_relution_import_artifacts_modules.recommendation_normalizer import (
    normalize_recommendations,
)
from _generated_trees import RESTORE_PENDING, restore_tree
from _harvest_vendor_guidance_modules.common import (
    REPO_ROOT,
    VENDOR_DIR,
    WINDOWS_WORKBOOK_PATH,
)
from _harvest_vendor_guidance_modules.vendor_mapping_artifacts import (
    build_baseline_summary,
    update_readme,
)
from _harvest_vendor_guidance_modules.vendor_mapping_semantic import (
    workbook_help_by_title,
)
from _harvest_vendor_guidance_modules.vendor_mapping_text import write_json
from _harvest_vendor_guidance_modules.vendor_source_catalog import (
    CURATED_PLATFORM_GUIDANCE,
    WINDOWS_BASELINE_PATH,
    WINDOWS_POLICY_RULES_PATH,
    WINDOWS_REXP_EVIDENCE_PATH,
)
from _harvest_vendor_guidance_modules.vendor_source_recommendations import (
    build_recommendations as _build_recommendations,
)
from _harvest_vendor_guidance_modules.vendor_source_refresh import (
    copy_downloads,
    refresh_downloads,
)
from _harvest_vendor_guidance_modules.vendor_windows_mapping import (
    build_windows_recommendation,
)
from _recommendation_mapping_modules.candidate_inference_index import (
    build_setting_index,
)
from _recommendation_mapping_modules.field_matching_windows_csp import (
    load_windows_custom_csp_evidence,
)
from _tooling_text_io import read_json


def build_recommendations(
    field_index: dict[str, list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """Build curated Android/macOS and Windows vendor recommendations."""

    return _build_recommendations(
        field_index,
        CURATED_PLATFORM_GUIDANCE,
        WINDOWS_BASELINE_PATH,
        WINDOWS_REXP_EVIDENCE_PATH,
        read_json,
        workbook_help_by_title,
        build_windows_recommendation,
        load_windows_custom_csp_evidence,
    )


def public_windows_policy_rules(value: Any) -> Any:
    """Remove publisher workstation prefixes from Windows baseline source paths."""

    if not isinstance(value, list):
        return value
    marker = "\\Windows 11 v24H2 Security Baseline\\"
    rows: list[Any] = []
    for entry in value:
        if not isinstance(entry, dict):
            rows.append(entry)
            continue
        row = dict(entry)
        source_file = row.get("SourceFile")
        if isinstance(source_file, str) and marker in source_file:
            row["SourceFile"] = (
                f"Windows 11 v24H2 Security Baseline\\{source_file.split(marker, 1)[1]}"
            )
        rows.append(row)
    return rows


def harvest_vendor_guidance(
    output_root: Path, refresh: bool, *, build_artifacts: bool = True
) -> None:
    """Build vendor artifacts from checked-in or refreshed source downloads."""

    # Promotions are merged into the catalogue below, so a bad ledger entry has to stop the run before that.
    check_manual_promotions()
    output_root = output_root.resolve()
    output_vendor_dir = output_root / "example" / "vendor-references"
    refresh_backup_root: Path | None = None
    derived_started = False
    if refresh:
        refresh_status_path = (
            output_root
            / "example"
            / "recommendation-coverage"
            / "vendor-refresh-status.json"
        )
        refresh_backup_root = Path(
            tempfile.mkdtemp(
                prefix="vendor-pipeline-backup-", dir=output_vendor_dir.parent
            )
        )
        back_up_vendor_state(output_vendor_dir, refresh_backup_root)
        try:
            refresh_downloads(output_vendor_dir)
        except BaseException as error:
            restore_refresh_backup(output_vendor_dir, refresh_backup_root)
            write_refresh_failure(refresh_status_path, error)
            raise
    elif not output_root.exists() or not output_root.samefile(REPO_ROOT):
        copy_downloads(output_vendor_dir)

    try:
        sources = read_json(VENDOR_DIR / "sources.json")
        field_index = build_setting_index()
        recommendations = normalize_recommendations(
            "vendor",
            build_recommendations(field_index),
            get_promotions=manual_promotions_by_recommendation,
        )
        write_json(output_vendor_dir / "sources.json", sources)
        write_json(
            output_vendor_dir
            / "downloads"
            / "derived"
            / "windows-26h2-intune-baseline.json",
            read_json(WINDOWS_BASELINE_PATH),
        )
        write_json(
            output_vendor_dir
            / "downloads"
            / "derived"
            / "windows-24h2-policy-rules.json",
            public_windows_policy_rules(read_json(WINDOWS_POLICY_RULES_PATH)),
        )
        write_json(
            output_vendor_dir / "downloads" / "derived" / "windows-24h2-workbook.json",
            read_json(WINDOWS_WORKBOOK_PATH),
        )
        write_json(output_vendor_dir / "vendor-recommendations.json", recommendations)
        write_json(
            output_vendor_dir / "vendor-relution-baseline.json",
            build_baseline_summary(sources, recommendations),
        )
        if output_root.samefile(REPO_ROOT) and build_artifacts:
            derived_started = True
            build_source_artifacts("vendor")
        update_readme(output_vendor_dir, sources, recommendations)
    except BaseException as error:  # Ctrl-C must restore too
        if refresh and refresh_backup_root is not None:
            restore_refresh_backup(output_vendor_dir, refresh_backup_root)
            write_refresh_failure(refresh_status_path, error, derived_started)
        raise
    else:
        if refresh:
            write_json(
                refresh_status_path,
                {
                    "schemaVersion": 1,
                    "checkedAt": datetime.now(UTC).date().isoformat(),
                    "outcome": "refreshed-transactionally",
                    "retainedPreviousSnapshot": False,
                },
            )
    finally:
        # Only a restore that failed leaves the marker; its backup is then kept.
        if (
            refresh_backup_root is not None
            and not (refresh_backup_root / RESTORE_PENDING).exists()
        ):
            shutil.rmtree(refresh_backup_root, ignore_errors=True)


def back_up_vendor_state(output_vendor_dir: Path, backup_root: Path) -> None:
    """Keep the downloads and the catalogues that a refresh rewrites."""

    downloads = output_vendor_dir / "downloads"
    if downloads.exists():
        shutil.copytree(downloads, backup_root / "downloads")
    for path in output_vendor_dir.glob("*.json"):
        shutil.copy2(path, backup_root / path.name)


def restore_refresh_backup(output_vendor_dir: Path, backup_root: Path) -> None:
    """Restore the last complete vendor snapshot after any pipeline failure."""

    pending = backup_root / RESTORE_PENDING
    pending.touch()
    if (backup_root / "downloads").exists():
        restore_tree(output_vendor_dir / "downloads", backup_root / "downloads")
    for path in backup_root.glob("*.json"):
        shutil.copy2(path, output_vendor_dir / path.name)
    pending.unlink()


def write_refresh_failure(
    path: Path, error: BaseException, derived_started: bool = False
) -> None:
    """Record a failed refresh without claiming the retained bytes are current.

    The downloads and the vendor catalogues are back. What the artifact build had already derived from the new
    catalogue (settings, templates, coverage reports) is not: those files are tracked, and git shows and restores them.
    """

    if derived_started:
        print(
            "The vendor catalogue is restored, but artifacts below example/ may already be derived from the new one."
            " Compare them with git before using them.",
            file=sys.stderr,
        )
    write_json(
        path,
        {
            "schemaVersion": 1,
            "checkedAt": datetime.now(UTC).date().isoformat(),
            "outcome": "failed-retained-previous-snapshot",
            "retainedPreviousSnapshot": True,
            "derivedArtifactsMayBeNewer": derived_started,
            "errorType": type(error).__name__,
            "error": str(error),
        },
    )
