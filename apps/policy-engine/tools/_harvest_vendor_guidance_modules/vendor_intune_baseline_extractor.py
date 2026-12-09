"""Extract one Windows version's baseline rows from a saved Intune MDM reference page."""

from __future__ import annotations

import re
from difflib import SequenceMatcher
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

VERSION_RE = re.compile(r"^[0-9]{2}H[0-9]$")
H2_RE = re.compile(r"Security Baseline for Windows, version (\w+)", re.IGNORECASE)
VALUE_PREFIX_RE = re.compile(r"^Baseline defaults?:?\s*", re.IGNORECASE)


def collapse(text: str) -> str:
    """Collapse internal whitespace the way the existing derived files do."""

    return " ".join(text.split())


class IntuneBaselineParser(HTMLParser):
    """Walk the page and emit rows for the requested baseline version only."""

    def __init__(self, version: str) -> None:
        """Start outside every version section."""

        super().__init__(convert_charrefs=True)
        self.version = version.lower()
        self.active = False
        self.category = ""
        self.heading = ""
        self.section = ""
        self.capture: str | None = None
        self.text = ""
        self.items: list[dict[str, Any]] = []
        self.in_table = False
        self.table_rows: list[list[str]] = []
        self.cell: list[str] | None = None
        self.rows: list[dict[str, Any]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        """Track headings, list items, values and tables."""

        if tag in {"h2", "h3", "h4"}:
            self.finish_value()
            self.capture, self.text = tag, ""
        elif not self.active:
            return
        elif tag == "li":
            self.finish_value()
            self.items.append({"title": None, "value": None})
        elif tag == "strong" and self.items and self.items[-1]["title"] is None:
            self.capture, self.text = "strong", ""
        elif tag in {"br", "ul"}:
            self.finish_value()
        elif tag == "table" and self.items and self.items[-1]["value"] is not None:
            self.in_table, self.table_rows = True, []
        elif self.in_table and tag == "tr":
            self.table_rows.append([])
        elif self.in_table and tag in {"td", "th"}:
            self.cell = []

    def handle_endtag(self, tag: str) -> None:
        """Close headings, titles, cells, tables and list items."""

        if tag == self.capture:
            self.capture_done(tag)
        elif self.cell is not None and tag in {"td", "th"}:
            self.table_rows[-1].append(collapse(" ".join(self.cell)))
            self.cell = None
        elif self.in_table and tag == "table":
            self.in_table = False
            self.finish_value([" ".join(row) for row in self.table_rows])
        elif tag in {"p", "em"}:
            self.finish_value()
        elif tag == "li" and self.items:
            self.finish_value()
            item = self.items.pop()
            if item["title"] is not None and item["value"] is None:
                raise ValueError(f"Setting without a baseline default: {item['title']}")

    def handle_data(self, data: str) -> None:
        """Collect heading, title, value and cell text."""

        if self.cell is not None:
            self.cell.append(data)
        elif self.capture is not None:
            self.text += data
        elif self.active and self.items and self.items[-1]["title"] is not None:
            item = self.items[-1]
            if item["value"] is None and VALUE_PREFIX_RE.match(collapse(data)):
                item["value"] = ""
            if item["value"] is not None and not self.in_table:
                item["value"] += data

    def capture_done(self, tag: str) -> None:
        """Apply a finished heading or title capture."""

        text = collapse(self.text)
        self.capture = None
        if tag == "h2":
            match = H2_RE.search(text)
            self.active = bool(match) and match.group(1).lower() == self.version
            self.section = self.category = ""
            self.items = []
        elif not self.active:
            return
        elif tag == "h3":
            self.category = self.section = text
        elif tag == "h4":
            self.heading = text
            if " > " in text or not self.section:
                self.section = text
        elif tag == "strong":
            self.items[-1]["title"] = text

    def finish_value(self, table_value: list[str] | None = None) -> None:
        """Emit a row once the current item's baseline default is complete."""

        if not (self.active and self.items):
            return
        item = self.items[-1]
        if item["title"] is None or item.get("done") or item["value"] is None:
            return
        value: Any = table_value
        if value is None:
            text = VALUE_PREFIX_RE.sub("", collapse(item["value"]))
            if not text:
                return
            value = text
        item["done"] = True
        parent = self.items[-2]["title"] if len(self.items) > 1 else None
        self.rows.append(
            {
                "section": self.section,
                "title": item["title"],
                "recommendedValue": value,
                "parentTitle": parent,
            }
        )


def extract_intune_baseline(html_path: Path, version: str) -> list[dict[str, Any]]:
    """Return the derived-baseline rows for one version, failing closed on gaps."""

    if not VERSION_RE.fullmatch(version):
        raise ValueError(f"Unsupported baseline version: {version}")
    parser = IntuneBaselineParser(version)
    parser.feed(html_path.read_text(encoding="utf8"))
    parser.close()
    if not parser.rows:
        raise ValueError(f"No baseline rows found for version {version}")
    for row in parser.rows:
        if not row["title"] or not row["recommendedValue"] or not row["section"]:
            raise ValueError(f"Incomplete baseline row: {row}")
    return parser.rows


def keep_previous_order(
    rows: list[dict[str, Any]], previous: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Keep rows known from the previous derived file in place and append new ones.

    Recommendation ids are built from the row position, so a row inserted in the middle of
    the page would renumber every later recommendation.
    """

    titles = [row["title"] for row in rows]
    matcher = SequenceMatcher(None, [row["title"] for row in previous], titles, autojunk=False)
    kept: list[dict[str, Any]] = []
    added: list[dict[str, Any]] = []
    for tag, old_start, old_end, new_start, new_end in matcher.get_opcodes():
        if tag == "equal":
            kept.extend(rows[new_start:new_end])
        elif tag == "insert":
            added.extend(rows[new_start:new_end])
        else:
            gone = [row["title"] for row in previous[old_start:old_end]]
            raise ValueError(
                f"Previous rows were removed or renamed, ids would shift: {gone}"
            )
    return kept + added
