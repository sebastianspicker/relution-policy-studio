"""Small self-check run before every build."""

from .links import detect_links
from .text import cis_strength, first_sentence, rewrite_title


def _rec(item, value, op="atLeast", ordered=True):
    c = {"path": "/x", "operator": op, "value": value}
    if ordered:
        c["strength"] = {"comparison": "ordered", "strongerDirection": "higher"}
    return {
        "item": item, "kinds": ["windows"], "mapping": "exact", "answers": [{"id": "comply", "sets": [{"family": "f", "target": "t", "values": {"x": value}}]}],
        "constraints": [c], "sameAs": [],
    }


def self_test():
    assert rewrite_title('Ensure "Siri" is set to "Disabled"') == ('Set "Siri" to "Disabled"?', "Siri: Disabled", "Disabled")
    assert rewrite_title("Ensure AirDrop is blocked")[0] == "Ensure AirDrop is blocked?"
    assert cis_strength(["Level 2 (L2)"]) == "level-2" and cis_strength(["Level 1 - Supervised Devices"]) == "level-1"
    assert first_sentence("One. Two.") == "One." and len(first_sentence("a" * 300)) == 240
    agree, differ, contradict = [_rec("a", 8), _rec("b", 8)], [_rec("a", 6), _rec("b", 8)], [_rec("a", True, "equals", False), _rec("b", False, "equals", False)]
    for recs, state in ((agree, "agree"), (differ, "differ"), (contradict, "contradict")):
        groups = detect_links(recs)
        assert groups == [["a", "b"]] and recs[0]["linkState"] == state and recs[0]["sameAs"] == ["b"], state
    assert differ[0]["parameter"]["allowedValues"] == [6, 8] and differ[0]["parameter"]["defaultValue"] == 6
