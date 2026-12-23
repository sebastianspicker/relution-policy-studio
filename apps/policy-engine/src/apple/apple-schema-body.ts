/** Reads and updates Apple schema profile payload-body JSON without exposing raw plist XML. */
import { parsePayloadBodyJson } from "./apple-payload-json.js";
import { CUSTOM_SETTINGS_ID } from "./apple-schema-custom-settings.js";
import { normalizeAppleSchemaValues } from "./apple-schema-normalization.js";
import { appleSchemaPayloadFromValues, appleSchemaPayloadValue } from "./apple-schema-payload.js";
import { appleSchemaDataValueFromPayload } from "./apple-schema-payload-json.js";
import { assertPayloadType } from "./apple-profile-values.js";
import { appleSchemaValuesFromPayloadBody, extractAppleSchemaValues, storedAppleSchemaValues } from "./apple-schema-payload-values.js";
import { createAppleSchemaProfileDetails } from "./apple-schema-profile-details.js";
import { newAppleProfileUuid } from "./apple-profile.js";
import { storedPayloadBody } from "./apple-stored-payload.js";
import type { AppleSchemaEntry, AppleSchemaField, AppleSchemaValues, DdmArtifact, MdmCommandArtifact } from "./apple-schema-types.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";

export { extractAppleSchemaValues, storedAppleSchemaValues };

export function extractAppleSchemaPayloadBodyJson(details: JsonRecord | undefined, entry: AppleSchemaEntry): string {
  return JSON.stringify(extractAppleSchemaPayloadBody(details, entry), null, 2);
}

/** Stores a submitted payload body as it stands; the form values are only derived from it. */
export function updateAppleSchemaProfileDetailsFromPayloadBodyJson(
  details: JsonRecord,
  entry: AppleSchemaEntry,
  payloadBodyJson: string,
): JsonRecord {
  const submitted = parsePayloadBodyJson(payloadBodyJson);
  const body = entry.id === CUSTOM_SETTINGS_ID ? submitted : Object.fromEntries(Object.entries(submitted).map(([key, value]) => {
    const field = entry.fields.find((candidate) => candidate.payloadKey === key);
    return [key, field === undefined ? value : checkedPayloadValue(field, value)];
  }));
  return createAppleSchemaProfileDetails(entry, appleSchemaValuesFromPayloadBody(entry, body), details, body);
}

function checkedPayloadValue(field: AppleSchemaField, value: unknown): unknown {
  if (field.kind === "data") return appleSchemaPayloadValue(field, appleSchemaDataValueFromPayload(value));
  assertPayloadType(field.kind, field.payloadKey, value);
  return value;
}

export function createDdmArtifact(entry: AppleSchemaEntry, values: AppleSchemaValues = {}): DdmArtifact {
  const normalized = normalizeAppleSchemaValues(entry, values);
  return { uuid: newAppleProfileUuid(), schemaId: entry.id, kind: entry.kind, identifier: entry.identifier, title: entry.title, values: normalized, payload: appleSchemaPayloadFromValues(entry, normalized) };
}

export function createMdmCommandArtifact(entry: AppleSchemaEntry, values: AppleSchemaValues = {}): MdmCommandArtifact {
  const normalized = normalizeAppleSchemaValues(entry, values);
  return { uuid: newAppleProfileUuid(), schemaId: entry.id, requestType: entry.identifier, title: entry.title, values: normalized, payload: { RequestType: entry.identifier, ...appleSchemaPayloadFromValues(entry, normalized) } };
}

function extractAppleSchemaPayloadBody(details: JsonRecord | undefined, entry: AppleSchemaEntry): JsonRecord {
  const dataKeys = new Set(entry.fields.filter((field) => field.kind === "data").map((field) => field.payloadKey));
  const body = storedPayloadBody(details) ?? appleSchemaPayloadFromValues(entry, normalizeAppleSchemaValues(entry, extractAppleSchemaValues(details, entry)));
  // Only a known data field may be shown as plain base64; elsewhere the type would be lost when the text is applied again.
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, dataKeys.has(key) ? appleSchemaDataValueFromPayload(value) : value]));
}
