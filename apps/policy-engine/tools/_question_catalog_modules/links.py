"""Link detection between records whose comply answers set the same field."""

import json
from collections import defaultdict
from itertools import combinations

from _build_relution_import_artifacts_modules.limit_directions import ZERO_IS_STRICTEST

from .devices import DEVICE_KINDS

KIND_PLATFORM = {kind: platform for kind, _label, platform, _benchmarks in DEVICE_KINDS}

RANK = {"agree": 0, "differ": 1, "contradict": 2}


def _fields(rec):
    """(platform, family, target, path) of every field the comply answer asserts.

    A path belongs to the set that writes its first key, a set counts only on its own platform, and Windows custom
    settings are one target per name; otherwise unrelated settings would look like the same field.
    """
    platforms = {KIND_PLATFORM[k] for k in rec["kinds"] if k in KIND_PLATFORM}
    out = set()
    for a in rec["answers"]:
        if a["id"] != "comply":
            continue
        for s in a.get("sets", []):
            name = s["values"].get("name") if s["target"] == "WINDOWS_CUSTOM_CSP" else None
            target = f'{s["target"]}:{name}' if isinstance(name, str) else s["target"]
            for path in _cons(rec):
                if path.split("/")[1] in s["values"]:
                    for platform in [s["platform"]] if s.get("platform") else platforms:
                        out.add((platform, s["family"], target, path))
    return out


def _cons(rec):
    out = {}
    for c in rec.get("constraints", []):
        out.setdefault(c["path"], c)
    return out


def _same(a, b):
    return (a["operator"], json.dumps(a["value"], sort_keys=True)) == (b["operator"], json.dumps(b["value"], sort_keys=True))


def _satisfies(c, value):
    """Whether a value meets one item's constraint: its order for atLeast/atMost, equality otherwise."""
    number = isinstance(value, (int, float)) and isinstance(c["value"], (int, float)) and not isinstance(value, bool)
    if c["operator"] == "atLeast" and number:
        return value >= c["value"]
    if c["operator"] == "atMost" and number:
        # 0 switches most upper limits off; only for delays it is the strictest value (see limit-values.ts).
        return value <= c["value"] and (value > 0 or c["value"] == 0 or c["path"].rsplit("/", 1)[-1] in ZERO_IS_STRICTEST)
    return json.dumps(value, sort_keys=True) == json.dumps(c["value"], sort_keys=True)


def _may_link(a, b):
    if not set(a["kinds"]) & set(b["kinds"]):
        return False
    return not (a.get("benchmark") and b.get("benchmark") and a["benchmark"] != b["benchmark"])


def _scalar_type(v):
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    return "string" if isinstance(v, str) else None


def _sort_key(v):
    return (type(v).__name__, v) if _scalar_type(v) else ("zz", json.dumps(v))


def _numeric(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def normalize_limits(records):
    """IT-Grundschutz thresholds are limits: give them the direction other sources state for the same field."""
    direction = {}
    for rec in records:
        cons = _cons(rec)
        for field in _fields(rec):
            if cons[field[3]]["operator"] in ("atLeast", "atMost"):
                direction[field] = cons[field[3]]
    for rec in records:
        if rec["catalogue"] != "itgs":
            continue
        cons = _cons(rec)
        for field in _fields(rec):
            known, c = direction.get(field), cons[field[3]]
            if known and c["operator"] == "equals" and _numeric(c["value"]):
                c["operator"], c["strength"] = known["operator"], dict(known["strength"])


def add_value_parameters(records):
    """An item with one ordered limit lets the user choose a stricter value than the source asks."""
    for rec in records:
        ordered = [c for c in rec.get("constraints", []) if c["operator"] in ("atLeast", "atMost") and _numeric(c["value"])]
        if len(ordered) != 1 or "parameter" in rec or rec["mapping"] not in ("exact", "verified"):
            continue
        c = ordered[0]
        bound = "minimum" if c["operator"] == "atLeast" else "maximum"
        rec["parameter"] = {"path": c["path"], "valueType": _scalar_type(c["value"]), bound: c["value"], "defaultValue": c["value"]}
        if bound == "maximum" and c["value"] > 0 and c["path"].rsplit("/", 1)[-1] not in ZERO_IS_STRICTEST:
            rec["parameter"]["minimum"] = 1


def limit_parameters(records, limits):
    """Cut every range to the values Relution accepts; the server's limits are not part of the guidance."""
    for rec in records:
        param = rec.get("parameter")
        if param is None or "allowedValues" in param or param["valueType"] not in ("integer", "number"):
            continue
        targets = {s["target"] for a in rec["answers"] for s in a.get("sets", []) if s["family"] == "relution-native"}
        for target in sorted(targets):
            for bound, stricter in (("minimum", max), ("maximum", min)):
                known = limits(target, param["path"]).get(bound)
                if known is not None:
                    param[bound] = stricter(param.get(bound, known), known)


def detect_links(records):
    """Fill sameAs, linkState and differ parameters in place; return the groups (lists of item ids)."""
    buckets = defaultdict(list)
    for rec in records:
        if rec["mapping"] not in ("exact", "verified") or not rec["kinds"]:
            continue
        for field in _fields(rec):
            buckets[field].append(rec)
    pairs = {}
    for (_, _, _, path), members in buckets.items():
        for a, b in combinations(members, 2):
            if a["item"] != b["item"] and _may_link(a, b):
                ca, cb = _cons(a)[path], _cons(b)[path]
                # Two lists that must each be contained are both satisfied by their union, which the build writes.
                if _same(ca, cb) or ca["operator"] == cb["operator"] == "containsAll":
                    state = "agree"
                else:
                    # One of the two values meets both sources (8 where one asks at least 6 and the other exactly 8).
                    both = any(_satisfies(ca, v) and _satisfies(cb, v) for v in (ca["value"], cb["value"]))
                    state = "differ" if both else "contradict"
                key = (a["item"], b["item"])
                pairs.setdefault(key, {})[path] = state
    by_id = {r["item"]: r for r in records}
    peers, parent, differing = defaultdict(set), {}, defaultdict(lambda: defaultdict(set))

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for (ia, ib), paths in pairs.items():
        state = max(paths.values(), key=RANK.get)
        a, b = by_id[ia], by_id[ib]
        # Only items that assert exactly the same fields are one question; an overlap is a partial link ("#part").
        # A control that spans platforms and a single-platform item are compared on the platforms they share.
        fa, fb = _fields(a), _fields(b)
        common = {f[0] for f in fa} & {f[0] for f in fb}
        full = {f for f in fa if f[0] in common} == {f for f in fb if f[0] in common}
        for me, other in ((ia, ib), (ib, ia)):
            peers[me].add(other if full else f"{other}#part")
            cur = by_id[me].get("linkState", "agree")
            by_id[me]["linkState"] = state if RANK[state] > RANK[cur] else cur
        if not full:
            find(ia), find(ib)
            continue
        parent[find(ia)] = find(ib)
        for path, st in paths.items():
            if st == "differ":
                differing[ia][path] = differing[ib][path] = None
    groups = defaultdict(list)
    for item in peers:
        groups[find(item)].append(item)
    out = sorted(sorted(g) for g in groups.values() if len(g) > 1)
    for g in out:
        paths = sorted({p for i in g for p in differing.get(i, {})})
        for path in paths:
            vals = {i: _cons(by_id[i])[path]["value"] for i in g if path in _cons(by_id[i])}
            distinct = sorted({json.dumps(v): v for v in vals.values()}.values(), key=_sort_key)
            for i, v in vals.items():
                vt = _scalar_type(v)
                if vt and "parameter" not in by_id[i] and path in differing.get(i, {}):
                    by_id[i]["parameter"] = {
                        "path": path, "valueType": vt, "allowedValues": distinct, "defaultValue": v,
                    }
    for item, others in peers.items():
        by_id[item]["sameAs"] = sorted(others)
    return out


def set_ask_in(records):
    """Rule: quick for contradicting links, normal for records answered together with others, detailed otherwise."""
    for rec in records:
        if rec.get("linkState") == "contradict":
            rec["askIn"] = "quick"
        elif any(not other.endswith("#part") for other in rec["sameAs"]):
            rec["askIn"] = "normal"
        else:
            rec["askIn"] = "detailed"
