"""Device kinds and the rules that assign catalogue items to them."""

ANDROID = ["android-fully-managed", "android-work-profile-company"]
IPAD = "ipados-supervised"

# kind id, label, platform, [(osVersion, benchmark id)]
DEVICE_KINDS = [
    (IPAD, "iPad (supervised)", "IOS",
     [("17", "cis-apple-ios-17-ipados-17-intune-1-0-0"), ("18", "cis-apple-ipados-18-2-0-0"), ("26", "cis-apple-ipados-26-1-0-0")]),
    ("macos", "Mac", "MACOS",
     [("15", "cis-apple-macos-15-sequoia-2-0-0"), ("26", "cis-apple-macos-26-tahoe-1-0-0"), ("27", "cis-apple-macos-27-golden-gate-1-0-0")]),
    ("tvos", "Apple TV", "TVOS", []),
    ("android-fully-managed", "Android, fully managed", "ANDROID_ENTERPRISE", [("16", "cis-google-android-1-6-0")]),
    ("android-work-profile-company", "Android, work profile on a company device", "ANDROID_ENTERPRISE", [("16", "cis-google-android-1-6-0")]),
    ("windows", "Windows", "WINDOWS", [("11", "cis-microsoft-windows-11-enterprise-5-1-1")]),
    # No platform: answers about the institution itself, which no archive can hold.
    ("institution", "Institution (organizational controls)", "", []),
]

PLATFORM_KINDS = {
    "IOS": [IPAD], "MACOS": ["macos"], "TVOS": ["tvos"], "ANDROID_ENTERPRISE": ANDROID, "WINDOWS": ["windows"],
}

# Benchmarks whose rows apply to a kind; iPadOS rows are further limited to supervised ones.
BENCHMARK_KINDS = {
    "cis-apple-ios-17-ipados-17-intune-1-0-0": [IPAD],
    "cis-apple-ipados-18-2-0-0": [IPAD],
    "cis-apple-ipados-26-1-0-0": [IPAD],
    "cis-apple-macos-15-sequoia-2-0-0": ["macos"],
    "cis-apple-macos-26-tahoe-1-0-0": ["macos"],
    "cis-apple-macos-27-golden-gate-1-0-0": ["macos"],
    "cis-google-android-1-6-0": ANDROID,
    "cis-microsoft-windows-11-enterprise-5-1-1": ["windows"],
    "cis-microsoft-defender-antivirus-1-0-0": ["windows"],
}
IPAD_BENCHMARKS = {"cis-apple-ios-17-ipados-17-intune-1-0-0", "cis-apple-ipados-18-2-0-0", "cis-apple-ipados-26-1-0-0"}
NO_BENCHMARK_FIELD = {"cis-microsoft-defender-antivirus-1-0-0"}


def cis_kinds(benchmark_id, supervised):
    if benchmark_id in IPAD_BENCHMARKS and not supervised:
        return []
    return list(BENCHMARK_KINDS.get(benchmark_id, []))


def _values(predicates, field):
    for p in predicates:
        if p["field"] == field:
            v = p["value"]
            yield v if isinstance(v, list) else [v]


def predicate_kinds(platform, predicates):
    """Kinds of a vendor or bsi record: by platform, narrowed by channel, ownership and supervision predicates."""
    kinds = list(PLATFORM_KINDS.get(platform, []))
    for values in _values(predicates, "enrollmentChannel"):
        if platform == "ANDROID_ENTERPRISE":
            keep = []
            if "ANDROID_ENTERPRISE_DEVICE_OWNER" in values:
                keep.append("android-fully-managed")
            if "ANDROID_ENTERPRISE_PERSONAL_PROFILE_ENABLED" in values:
                keep.append("android-work-profile-company")
            kinds = [k for k in kinds if k in keep]
        elif platform not in values:
            kinds = []
    for values in _values(predicates, "deviceOwnership"):
        if values == ["user"]:
            kinds = []
    for values in _values(predicates, "supervision"):
        if values == ["unsupervised"]:
            kinds = []
    return sorted(kinds)
