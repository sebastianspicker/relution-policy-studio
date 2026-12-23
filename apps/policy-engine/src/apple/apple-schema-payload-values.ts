/** Recovers editor field values from an Apple schema payload-body JSON document. */
import { hasOwn } from "./apple-compat-value-primitives.js";
import { appleScalarValueFromPayload } from "./apple-profile-values.js";
import { CUSTOM_SETTINGS_ID, customSettingsValuesFromPayloadBody } from "./apple-schema-custom-settings.js";
import { appleSchemaDataValueFromPayload } from "./apple-schema-payload-json.js";
import type { AppleSchemaEntry, AppleSchemaField, AppleSchemaValues } from "./apple-schema-types.js";
import { appleProfileMetadata } from "./apple-profile.js";
import { storedPayloadBody } from "./apple-stored-payload.js";
import { asRecord, type JsonRecord } from "../platform/serialization/json-guards.js";

/** Form values of a profile: the stored ones of this editor, or those its payload holds when another tool wrote it. */
export function extractAppleSchemaValues(details: JsonRecord | undefined, entry: AppleSchemaEntry): AppleSchemaValues {
  const stored = storedAppleSchemaValues(details, entry);
  for (const field of entry.fields) if (field.required && !hasOwn(stored, field.path)) stored[field.path] = field.defaultValue;
  return stored;
}

/** Only what the profile states, for comparing it with a recommendation. A missing key never looks like a set value. */
export function storedAppleSchemaValues(details: JsonRecord | undefined, entry: AppleSchemaEntry): AppleSchemaValues {
  const metadata = appleProfileMetadata(details);
  const body = metadata?.schemaId === entry.id ? undefined : storedPayloadBody(details);
  if (body !== undefined) return statedValues(entry, body);
  const stored = asRecord(metadata?.values) ?? {};
  return Object.fromEntries(entry.fields.filter((field) => hasOwn(stored, field.path)).map((field) => [field.path, stored[field.path]]));
}

export function appleSchemaValuesFromPayloadBody(entry: AppleSchemaEntry, payloadBody: JsonRecord): AppleSchemaValues {
  const required = entry.fields.filter((field) => field.required).map((field) => [field.path, field.defaultValue]);
  return { ...Object.fromEntries(required), ...statedValues(entry, payloadBody) };
}

function statedValues(entry: AppleSchemaEntry, payloadBody: JsonRecord): AppleSchemaValues {
  if (entry.id === CUSTOM_SETTINGS_ID) return customSettingsValuesFromPayloadBody(payloadBody);
  return Object.fromEntries(entry.fields.filter((field) => hasOwn(payloadBody, field.payloadKey))
    .map((field) => [field.path, appleSchemaFieldValueFromPayload(field, payloadBody[field.payloadKey])]));
}

function appleSchemaFieldValueFromPayload(field: AppleSchemaField, value: unknown): unknown {
  return field.kind === "data"
    ? appleSchemaDataValueFromPayload(value)
    : appleScalarValueFromPayload(field.kind, value, field.defaultValue, schemaListValue);
}

export function schemaListValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }
  return String(value ?? "")
    .split(/\r?\n/u)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}
