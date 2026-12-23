"""Replace generated directory trees without ever losing the previous one."""

from __future__ import annotations

import shutil
import tempfile
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path

# Written into a tree that a tool created outside the repository, so that a later run may replace it.
MARKER_NAME = ".generated-by-policy-studio-tools"
# Lies in a backup directory while a restore runs; a backup that still has it must be kept.
RESTORE_PENDING = "restore-pending"
# The only trees inside the repository that a rebuild may replace.
REPOSITORY_TREES = frozenset(
    {
        "example/bsi-references/relution-settings",
        "example/cis-references/relution-settings",
        "example/vendor-references/relution-settings",
        "example/relution-baseline-templates",
    }
)


def replacement_problem(
    target: Path, repository: Path, temporary: Path, has_marker: bool, protected: Path
) -> str | None:
    """Say why a tree must not be replaced; None when it is a known disposable location."""

    if target == protected or target in protected.parents or protected in target.parents:
        return "it is, contains or lies inside the source tree"
    if target == repository or target in repository.parents:
        return "it contains this repository"
    if repository in target.parents:
        if target.relative_to(repository).as_posix() in REPOSITORY_TREES:
            return None
        return "it is not a generated tree of this repository"
    if temporary in target.parents or has_marker:
        return None
    return f"it is neither below the temporary directory nor marked with {MARKER_NAME}"


def ensure_replaceable(target: Path, repository: Path, protected: Path) -> None:
    """Refuse to replace anything but a disposable tree. Identity counts, not the spelling of a path."""

    if target.is_symlink():
        raise ValueError(f"Refusing to replace {target}: it is a symbolic link")
    if not target.exists():
        return
    same = protected.exists() and any(
        path.samefile(protected) for path in (target, *target.parents)
    )
    problem = (
        "it is or lies inside the source tree"
        if same
        else replacement_problem(
            target.resolve(),
            repository.resolve(),
            Path(tempfile.gettempdir()).resolve(),
            (target / MARKER_NAME).is_file(),
            protected.resolve(),
        )
    )
    if problem is not None:
        raise ValueError(f"Refusing to replace {target}: {problem}")


@contextmanager
def replacing_repository_tree(target: Path, repository: Path) -> Generator[None]:
    """Let the caller write a generated tree anew; any failure puts the previous tree back."""

    relative = target.resolve().relative_to(repository.resolve()).as_posix()
    if target.is_symlink() or relative not in REPOSITORY_TREES:
        raise ValueError(f"Refusing to replace {target}: not a generated tree")
    previous = target.with_name(f".{target.name}.previous")
    outdated = target.with_name(f".{target.name}.outdated")
    if outdated.exists():  # an earlier run was killed while clearing up; its new tree is complete
        shutil.rmtree(outdated)
    if previous.exists():  # an earlier run was killed halfway
        restore_tree(target, previous)
    if target.exists():
        target.replace(previous)
    try:
        yield
    except BaseException:  # Ctrl-C must restore too
        restore_tree(target, previous)
        raise
    if previous.exists():
        # The rename decides that the new tree counts; clearing up can then be cut short at any point.
        previous.replace(outdated)
        shutil.rmtree(outdated)


def restore_tree(target: Path, backup: Path) -> None:
    """Move a backup back into place; the replaced tree is discarded only after that succeeded."""

    with tempfile.TemporaryDirectory(
        prefix=".discarded-", dir=target.parent
    ) as discarded:
        replaced = Path(discarded) / target.name
        if target.exists():
            target.replace(replaced)
        if backup.exists():
            try:
                backup.replace(target)
            except OSError:
                if replaced.exists():
                    replaced.replace(target)
                raise
