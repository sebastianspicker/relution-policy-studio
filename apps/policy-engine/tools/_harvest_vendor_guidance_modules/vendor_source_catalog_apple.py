"""Curated Apple iOS/iPadOS and macOS guidance rows added from the 2026-11 pages."""

from __future__ import annotations

from typing import Any

APPLE_IOS_AND_MACOS_GUIDANCE: list[dict[str, Any]] = [
    {
        "platform": "IOS",
        "sourceIds": ["apple-enforce-password-policies"],
        "title": "Enforce passcode policies on iPhone and iPad through device management",
        "section": "Password policies",
        "recommendedValue": "MANAGED_PASSWORD_POLICIES",
        "reason": (
            "Apple documents passcode policies for iOS and iPadOS that are enforced "
            "remotely through device management."
        ),
        "reasonSource": "apple-enforce-password-policies",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-passcode-declarative-configuration"],
        "title": "Require a complex passcode on iPhone and iPad",
        "section": "Password policies",
        "recommendedValue": "REQUIRE_COMPLEX_PASSCODE",
        "reason": (
            "Apple documents a complex passcode requirement that excludes repeated and "
            "sequential characters."
        ),
        "reasonSource": "apple-passcode-declarative-configuration",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-passcode-declarative-configuration"],
        "title": "Erase iPhone and iPad after a defined number of failed passcode attempts",
        "section": "Password policies",
        "recommendedValue": "MAX_FAILED_ATTEMPTS",
        "reason": (
            "Apple documents erasing the device after a specified number of incorrect "
            "attempts; the number is chosen by the organization."
        ),
        "reasonSource": "apple-passcode-declarative-configuration",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-device-management-deploy-software-updates"],
        "title": "Enforce iPhone and iPad software updates through declarative management",
        "section": "Software updates",
        "recommendedValue": "TARGET_VERSION_ENFORCEMENT",
        "reason": (
            "Apple documents the Software Update declarative configuration for enforcing "
            "software updates at a certain time; the target version and time are chosen "
            "by the organization."
        ),
        "reasonSource": "apple-device-management-deploy-software-updates",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-background-security-improvements"],
        "title": "Keep automatic Background Security Improvements installation turned on",
        "section": "Software updates",
        "recommendedValue": "ALWAYS_ON",
        "reason": (
            "Apple documents preventing users from turning off automatic installation "
            "of Background Security Improvements on supervised devices."
        ),
        "reasonSource": "apple-background-security-improvements",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-activation-lock"],
        "title": "Use organization-linked Activation Lock on organization-owned iPhone and iPad",
        "section": "Activation Lock",
        "recommendedValue": "ORGANIZATION_LINKED",
        "reason": (
            "Apple documents organization-linked Activation Lock, controlled by the "
            "device management service, for devices an organization owns."
        ),
        "reasonSource": "apple-activation-lock",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-managed-device-attestation"],
        "title": "Use Managed Device Attestation for trust evaluation on iPhone and iPad",
        "section": "Managed Device Attestation",
        "recommendedValue": "MANAGED_DEVICE_ATTESTATION",
        "reason": (
            "Apple documents Managed Device Attestation as verified device properties for "
            "access decisions."
        ),
        "reasonSource": "apple-managed-device-attestation",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-intelligence-declarative-configuration"],
        "title": "Manage Apple Intelligence features on supervised iPhone and iPad",
        "section": "Apple Intelligence",
        "recommendedValue": "APPLE_INTELLIGENCE_CONFIGURATION",
        "reason": (
            "Apple documents the Apple Intelligence configuration for controlling which "
            "features are available; which features to allow is chosen by the organization."
        ),
        "reasonSource": "apple-intelligence-declarative-configuration",
    },
    {
        "platform": "IOS",
        "sourceIds": ["apple-siri-declarative-configuration"],
        "title": "Manage Siri availability and use while locked on supervised iPhone and iPad",
        "section": "Siri",
        "recommendedValue": "SIRI_CONFIGURATION",
        "reason": (
            "Apple documents the Siri configuration for controlling Siri availability and "
            "use while the device is locked; the settings are chosen by the organization."
        ),
        "reasonSource": "apple-siri-declarative-configuration",
    },
    {
        "platform": "MACOS",
        "sourceIds": ["apple-passcode-declarative-configuration"],
        "title": "Require a complex password on managed Macs",
        "section": "Password policies",
        "recommendedValue": "REQUIRE_COMPLEX_PASSCODE",
        "reason": (
            "Apple documents a complex passcode requirement that excludes repeated and "
            "sequential characters, supported on macOS 13 and later."
        ),
        "reasonSource": "apple-passcode-declarative-configuration",
    },
    {
        "platform": "MACOS",
        "sourceIds": ["apple-background-security-improvements"],
        "title": "Keep automatic Background Security Improvements installation turned on for Macs",
        "section": "Software updates",
        "recommendedValue": "ALWAYS_ON",
        "reason": (
            "Apple documents preventing users from turning off automatic installation "
            "of Background Security Improvements on supervised devices."
        ),
        "reasonSource": "apple-background-security-improvements",
    },
    {
        "platform": "MACOS",
        "sourceIds": ["apple-intelligence-declarative-configuration"],
        "title": "Manage Apple Intelligence features on supervised Macs",
        "section": "Apple Intelligence",
        "recommendedValue": "APPLE_INTELLIGENCE_CONFIGURATION",
        "reason": (
            "Apple documents the Apple Intelligence configuration for controlling which "
            "features are available; which features to allow is chosen by the organization."
        ),
        "reasonSource": "apple-intelligence-declarative-configuration",
    },
    {
        "platform": "MACOS",
        "sourceIds": ["apple-siri-declarative-configuration"],
        "title": "Manage Siri availability and use while locked on supervised Macs",
        "section": "Siri",
        "recommendedValue": "SIRI_CONFIGURATION",
        "reason": (
            "Apple documents the Siri configuration for controlling Siri availability and "
            "use while the device is locked; the settings are chosen by the organization."
        ),
        "reasonSource": "apple-siri-declarative-configuration",
    },
]
