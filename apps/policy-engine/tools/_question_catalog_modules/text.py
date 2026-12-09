"""Wording and classification helpers for generated question records."""

import hashlib
import re

TITLE_RE = re.compile(r'^Ensure\s+"(?P<x>.+?)"\s+is\s+set\s+to\s+"(?P<y>[^"]*)"\s*\.?$')
SENTENCE_END = re.compile(r'(?<=[.!?])\s+(?=[A-Z0-9"(])')
SUPERVISED_RE = re.compile(r"Institutionally-Owned|\bSupervised\b")
MODE_ORDER = {"quick": 0, "normal": 1, "detailed": 2}


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def rewrite_title(title):
    """Return (question, asks, comply label) for a CIS or vendor title."""
    m = TITLE_RE.match(title)
    if m:
        x, y = m.group("x"), m.group("y")
        return f'Set "{x}" to "{y}"?', f"{x}: {y}", y or "Comply"
    return f"{title.rstrip('?')}?", title, "Comply"


def first_sentence(text, limit=240):
    """First sentence of benchmark text, cut at `limit` characters; empty when there is none."""
    flat = " ".join((text or "").split())
    flat = SENTENCE_END.split(flat, maxsplit=1)[0]
    return flat if len(flat) <= limit else flat[: limit - 1].rstrip() + "…"


def cis_strength(profiles):
    return "level-2" if profiles and profiles[0].startswith("Level 2") else "level-1"


def bsi_strength(value):
    return value if value in ("must", "should", "may") else "should"


def gspp_strength(modal):
    return {"MUSS": "must", "SOLLTE": "should", "KANN": "may"}[modal]


def norm_value(value):
    return (value or "").strip().strip('"\'').rstrip(".").strip('"\'').lower()


def default_meets(default, recommended):
    return bool(default) and bool(recommended) and norm_value(default) == norm_value(recommended)


def recommended_levels(kind, strength, in_essential, comply="comply", deviate="deviate", fallback="not-in-place"):
    if kind == "attestation":
        return {"essential": fallback, "managed": fallback, "high": fallback}
    managed = comply if strength in ("must", "should", "level-1", "vendor") else deviate
    essential = comply if strength == "must" or in_essential else deviate
    return {"essential": essential, "managed": managed, "high": comply}


def is_supervised_row(profiles):
    return any(SUPERVISED_RE.search(p) for p in profiles)
