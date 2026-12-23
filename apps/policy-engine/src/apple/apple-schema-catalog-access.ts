/** Selects Apple schema entries for editor and workspace consumers. */
import { appleProfileMetadata } from "./apple-profile.js";
import { CUSTOM_SETTINGS_ID, customSettingsSchemaEntry } from "./apple-schema-custom-settings.js";
import type { AppleSchemaCatalog, AppleSchemaEntry, AppleSchemaKind } from "./apple-schema-types.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";

export function appleSchemaEntriesForPlatform(
  catalog: AppleSchemaCatalog,
  platform: string,
  kind: AppleSchemaKind,
): AppleSchemaEntry[] {
  return catalog.entries
    .filter((entry) => entry.kind === kind && entry.identifier.length > 0 && entry.availability.platforms.includes(platform))
    .sort((left, right) => left.title.localeCompare(right.title));
}

export function findAppleSchemaEntry(catalog: AppleSchemaCatalog, id: string): AppleSchemaEntry | undefined {
  return catalog.entries.find((entry) => entry.id === id);
}

/** The schema entry whose editor wrote the profile. A matching payload type alone proves nothing about its content. */
export function findAppleSchemaProfileForDetails(catalog: AppleSchemaCatalog, details: JsonRecord | undefined): AppleSchemaEntry | undefined {
  const schemaId = details?.type === "APPLE_MOBILECONFIG" ? appleProfileMetadata(details)?.schemaId : undefined;
  if (typeof schemaId !== "string") return undefined;
  if (schemaId !== CUSTOM_SETTINGS_ID) return findAppleSchemaEntry(catalog, schemaId);
  const { displayName } = details ?? {};
  return customSettingsSchemaEntry({ domain: "com.example.app", settings: {}, ...(typeof displayName === "string" ? { displayName } : {}) });
}
