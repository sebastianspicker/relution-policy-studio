/** Finds mobileconfig-backed Apple compatibility settings and matches stored details. */
import type { AppleCompatSetting, JsonRecord } from "./apple-compat-types.js";
import { APPLE_COMPAT_SETTINGS } from "./apple-compat-settings.js";
import { appleProfileMetadata } from "./apple-profile.js";

export function appleCompatSettingsForPlatform(platform: string): AppleCompatSetting[] {
  return APPLE_COMPAT_SETTINGS.filter(
    (setting) => setting.status === "mobileconfig-backed" && setting.platforms.includes(platform),
  );
}

export function findAppleCompatSetting(id: string): AppleCompatSetting | undefined {
  return APPLE_COMPAT_SETTINGS.find((setting) => setting.id === id);
}

export function requireAppleCompatSetting(settingId: string): AppleCompatSetting {
  const setting = findAppleCompatSetting(settingId);
  if (setting === undefined || setting.status !== "mobileconfig-backed") {
    throw new Error(`Unsupported Apple compatibility setting: ${settingId}`);
  }
  return setting;
}

/** The setting whose editor wrote the profile. A matching payload type alone proves nothing about its content. */
export function findAppleCompatSettingForDetails(details: JsonRecord | undefined): AppleCompatSetting | undefined {
  const settingId = details?.type === "APPLE_MOBILECONFIG" ? appleProfileMetadata(details)?.settingId : undefined;
  return typeof settingId === "string" ? findAppleCompatSetting(settingId) : undefined;
}
