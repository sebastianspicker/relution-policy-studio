/** Validates and separates user-supplied JSON payload extensions. */
import { asRecord, type JsonRecord } from "../platform/serialization/json-guards.js";
import { parseJsonWithContext } from "../platform/serialization/json-parse.js";

const PAYLOAD_SHELL_KEYS = new Set(["PayloadDisplayName", "PayloadIdentifier", "PayloadType", "PayloadUUID", "PayloadVersion"]);

export function parsePayloadBodyJson(value: string, label = "Payload JSON"): JsonRecord {
  return omitPayloadShell(parseJsonRecordWithContext(value.length === 0 ? "{}" : value, label, "must be an object"));
}

export function omitPayloadShell(record: JsonRecord): JsonRecord {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !PAYLOAD_SHELL_KEYS.has(key)));
}

function parseJsonRecordWithContext(text: string, label: string, objectError: string): JsonRecord {
  const record = asRecord(parseJsonWithContext(text, `${label} JSON`));
  if (record === undefined) {
    throw new Error(`${label} ${objectError}`);
  }
  return record;
}
