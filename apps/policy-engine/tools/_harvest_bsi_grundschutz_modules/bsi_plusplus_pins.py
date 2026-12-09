"""UUID pins for the Grundschutz++ control IDs hard-coded in curated rules.

BSI renumbers controls between catalog releases (157 moved between 2026-04-20 and 2026-10-29),
so an ID alone can silently start to mean a different control. The UUID is stable.
"""
from __future__ import annotations

from typing import Any

GS_PLUSPLUS_CONTROL_PINS: dict[str, str] = {
    "ARCH.3.4": "45bb11ba-1018-430e-be4f-7cae54407f3c",
    "ARCH.4.1": "9ec9762e-c115-4e56-8b45-b88a872f47ce",
    "ARCH.5.1": "025c298a-7c8d-441d-b9d5-a1422556c6e1",
    "ASST.2.2": "b10fc10c-a3be-4b30-977a-6a2d020760d6",
    "ASST.2.3": "d55d7e49-436e-4783-9ad0-5f92619da743",
    "ASST.3.10": "52eee4a3-f5cf-444d-ad0c-9c83c693481b",
    "ASST.4.1": "ddfc1b03-9014-4317-a7bb-09980b234457",
    "ASST.4.2": "5ac7299f-708d-4a07-886f-1dd1228526c7",
    "ASST.6.1": "7dba0afd-96c5-4484-8b48-12fc45294247",
    "BER.3.10": "c37f30d1-8fd7-4497-b3f1-07d8f54b717c",
    "BER.3.12": "de11e8f3-d1fa-4b11-a6b0-e0d327b42849",
    "BER.4.1": "0e1f4190-44ad-48f0-9504-781aef585ba0",
    "BER.6.3": "f0722999-f8c4-4c75-810b-94d7563dd698",
    "BER.6.4": "af5ba77a-8d77-4a4f-8842-23ba9dedb829",
    "BER.7.10": "f9429a00-a0c2-434c-89d5-cb768d87a192",
    "BER.7.14": "681822fa-f526-4580-9436-7c7d4c94edf3",
    "DET.3.5": "1cd947a7-70a2-41c9-b3fd-90f3ef75838c",
    "DET.4.4": "a71bbf22-4b3a-41d0-8ec8-6de7a9790040",
    "DET.5.10": "b2c08460-0038-4f49-b459-dba756e55ae9",
    "DEV.7.2": "61b03a52-d68e-4bda-b715-91cac2e70e87",
    "KONF.2.4": "24c072af-d71b-4d57-8b8f-119194e5cb8a",
    "KONF.2.5": "a37d5c17-d296-4810-ac13-4a15e7b40e97",
    "KONF.3.2": "e760f62d-1c68-4665-b07b-5b2846550d59",
    "KONF.3.6": "4757578a-1000-49e7-96fa-d91affa2c768",
    "KONF.3.7": "e699dfd7-ecc7-4ca6-bce8-3cd1ba44804d",
    "KONF.4.5": "92eee157-2b9b-4a80-8f17-4b124590d72f",
    "KONF.6.1": "cc6a9a9d-cb65-4e22-aad5-d93f73e522b8",
    "KONF.6.4": "f129ae20-1423-4df0-a735-db8365592cd1",
    "KONF.6.14": "9b157336-4f35-43f5-90e2-704c00d452e5",
    "KONF.7.1": "7356791e-0f8c-4f3a-82f9-37f55a2d66b2",
    "KONF.7.2": "3fefd9d3-8925-4c08-b2b3-c92775b0279a",
    "KONF.7.6": "9ec7a448-9f0e-45bb-b71d-537fe2ef7f0c",
    "KONF.7.9": "6bb8fed8-6745-4b58-81cb-ddff66da28d9",
    "KONF.7.10": "02df7412-74de-45a2-abfd-aa8cf94ff93d",
    "KONF.7.15": "73cfb678-122c-4bca-a8b0-70673e70d285",
    "KONF.8.2": "5a8998f1-d49f-45aa-8b08-7eafd9b17415",
    "KONF.11.7": "e9c7f783-cc8f-499c-b556-8748f9420459",
    "KONF.12.3": "77690b80-cd45-47dd-9540-b8de5d67cbbe",
    "KONF.12.6": "1eb77ea1-1c97-4027-9098-a874951b0f47",
    "NOT.4.4": "20fa9557-7db9-4367-9592-35ca5d8e8be7",
    "NOT.4.8": "b443fd60-5e58-454b-8d57-baec8a876d22",
    "SENS.7.18": "d657ce0c-6970-4955-9452-d538a3fded99",
}


def assert_pinned_control_ids(
    control_ids: set[str], controls_by_id: dict[str, dict[str, Any]]
) -> None:
    """Fail closed when a curated control ID is unpinned or no longer names its pinned control."""
    by_uuid = {control["uuid"]: control_id for control_id, control in controls_by_id.items()}
    problems = []
    for control_id in sorted(control_ids):
        pinned = GS_PLUSPLUS_CONTROL_PINS.get(control_id)
        current = controls_by_id.get(control_id, {}).get("uuid")
        if pinned is None:
            problems.append(f"{control_id} has no UUID pin")
        elif current != pinned:
            problems.append(
                f"{control_id} is now {by_uuid.get(pinned, 'removed from the catalog')}"
            )
    if problems:
        raise ValueError(
            "Curated Grundschutz++ control IDs do not match the catalog: "
            + "; ".join(problems)
        )
