/** Converts normalized Apple schema field values into profile and protocol payload bodies. */
import { parseAppleJsonFieldValue } from "./apple-profile-values.js";
import { CUSTOM_SETTINGS_ID, customSettingsPayloadFromValues } from "./apple-schema-custom-settings.js";
import { normalizeAppleSchemaValue } from "./apple-schema-normalization.js";
import { isEmptyOptionalAppleSchemaValue } from "./apple-schema-optional-values.js";
import type { AppleSchemaEntry, AppleSchemaField, AppleSchemaValues } from "./apple-schema-types.js";
import type { PlistDataValue } from "./plist-types.js";

export function appleSchemaPayloadFromValues(entry: AppleSchemaEntry, values: AppleSchemaValues): Record<string, unknown> {
  if (entry.id === CUSTOM_SETTINGS_ID) {
    return customSettingsPayloadFromValues(values);
  }
  const payload: Record<string, unknown> = {};
  for (const field of entry.fields) {
    const value = values[field.path];
    if (!field.required && isEmptyOptionalAppleSchemaValue(field, value)) {
      continue;
    }
    payload[field.payloadKey] = appleSchemaPayloadValue(field, value);
  }
  return payload;
}

export function appleSchemaPayloadValue(field: AppleSchemaField, value: unknown): unknown {
  if (field.kind === "json") {
    return parseAppleJsonFieldValue(value, field.defaultValue);
  }
  if (field.kind === "data") {
    return { kind: "data", base64: appleDataText(field, value) } satisfies PlistDataValue;
  }
  return normalizeAppleSchemaValue(field, value);
}

const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]+-----([A-Za-z0-9+/=\s]+)-----END [A-Z0-9 ]+-----/gu;

/** Base64 for a data field. A pasted PEM certificate carries the same bytes between its marker lines. */
function appleDataText(field: AppleSchemaField, value: unknown): string {
  const text = typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
  const blocks = [...text.matchAll(PEM_BLOCK)];
  if (blocks.length > 1) throw new Error(`${field.title} takes one certificate, but ${String(blocks.length)} were given.`);
  const base64 = (blocks[0]?.[1] ?? text).replace(/\s+/gu, "");
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(base64)) throw new Error(`${field.title} must be base64 data or a PEM certificate.`);
  return base64;
}
