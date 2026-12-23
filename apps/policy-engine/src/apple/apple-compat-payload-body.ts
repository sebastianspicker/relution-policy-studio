/** Creates, reads and changes the payload of an Apple compatibility setting. The stored payload is the truth. */
import type { AppleCompatField, AppleCompatSetting, JsonRecord } from "./apple-compat-types.js";
import { asRecord } from "../platform/serialization/json-guards.js";
import { hasOwn } from "./apple-compat-value-primitives.js";
import { fieldValueFromPayload, normalizeFieldValue, payloadValueFromField } from "./apple-compat-field-values.js";
import { changedObjectListRows } from "./apple-compat-object-list-values.js";
import { formPayload, formPayloadKey } from "./apple-compat-payload-build.js";
import { compatValuesFromPayload } from "./apple-compat-payload-values.js";
import { createAppleCompatDetails } from "./apple-compat-profile-creation.js";
import { requireAppleCompatSetting } from "./apple-compat-setting-lookup.js";
import { parsePayloadBodyJson } from "./apple-payload-json.js";
import { assertPayloadType } from "./apple-profile-values.js";
import { appleProfileMetadata, createAppleProfileConfiguration } from "./apple-profile.js";
import { assertFormShowsAll, formShowsAll, storedPayloadBody } from "./apple-stored-payload.js";

const PAYLOAD_JSON = "payloadKeysJson";

export interface AppleCompatCreateOptions {
  uuidFactory?: () => string;
  now?: () => number;
}

export function createAppleCompatConfiguration(settingId: string, values: JsonRecord = {}, options: AppleCompatCreateOptions = {}): JsonRecord {
  const setting = requireAppleCompatSetting(settingId);
  return createAppleProfileConfiguration(() => createAppleCompatDetails(setting, newBody(setting, values), undefined, options.uuidFactory), options);
}

export function extractAppleCompatPayloadBodyJson(details: JsonRecord | undefined, setting: AppleCompatSetting): string {
  return JSON.stringify(currentBody(details, setting), null, 2);
}

/** Form values of a setting: read from the stored payload, or its defaults when there is none yet. */
export function extractAppleCompatValues(details: JsonRecord | undefined, setting: AppleCompatSetting): JsonRecord {
  return compatValuesFromPayload(setting, currentBody(details, setting));
}

/** Only what the payload states, for comparing it with a recommendation. */
export function storedCompatValues(details: JsonRecord, setting: AppleCompatSetting): JsonRecord | undefined {
  const body = storedPayloadBody(details);
  return body === undefined ? asRecord(appleProfileMetadata(details)?.values) : compatValuesFromPayload(setting, body, "omit");
}

/** Stores a submitted payload body as it stands; the form values are only derived from it. */
export function updateAppleCompatDetailsFromPayloadBodyJson(details: JsonRecord, settingId: string, payloadBodyJson: string): JsonRecord {
  const setting = requireAppleCompatSetting(settingId);
  return createAppleCompatDetails(setting, submittedBody(setting, payloadBodyJson, "body"), details);
}

function submittedBody(setting: AppleCompatSetting, json: string, part: string): JsonRecord {
  const body = parsePayloadBodyJson(json, `setting ${setting.id} payload ${part}`);
  for (const { kind, payloadKey } of setting.fields) if (payloadKey !== undefined && hasOwn(body, payloadKey)) assertPayloadType(kind, payloadKey, body[payloadKey]);
  return body;
}

/** Applies changed form values and leaves every other payload key as it is. A value of undefined removes the key. */
export function updateAppleCompatDetails(
  details: JsonRecord,
  settingId: string,
  changes: JsonRecord,
  options: { uuidFactory?: () => string } = {},
): JsonRecord {
  const setting = requireAppleCompatSetting(settingId);
  return createAppleCompatDetails(setting, changedBody(setting, currentBody(details, setting), changes), details, options.uuidFactory);
}

/** The payload key whose content the form cannot show completely; its fields must not be edited then. */
export function appleCompatHiddenContent(details: JsonRecord | undefined, setting: AppleCompatSetting): string | undefined {
  const key = formPayloadKey(setting);
  const body = currentBody(details, setting);
  return key === undefined || formShowsAll(shownContent(setting, body, key), body[key]) ? undefined : key;
}

function currentBody(details: JsonRecord | undefined, setting: AppleCompatSetting): JsonRecord {
  return storedPayloadBody(details) ?? newBody(setting, {});
}

function newBody(setting: AppleCompatSetting, values: JsonRecord): JsonRecord {
  const defaults = Object.fromEntries(setting.fields.map((field) => [field.id, field.defaultValue]));
  return PAYLOAD_JSON in defaults
    ? changedBody(setting, {}, { [PAYLOAD_JSON]: defaults[PAYLOAD_JSON], ...values })
    : formPayload(setting, { ...defaults, ...normalizedChanges(setting, values) });
}

/** What the form would write if nothing was changed. */
function shownContent(setting: AppleCompatSetting, body: JsonRecord, key: string): unknown {
  return formPayload(setting, compatValuesFromPayload(setting, body))[key];
}

function changedBody(setting: AppleCompatSetting, stored: JsonRecord, changes: JsonRecord): JsonRecord {
  const { [PAYLOAD_JSON]: json, ...fields } = changes;
  const start = typeof json === "string" ? submittedBody(setting, json, "keys") : stored;
  if (Object.keys(fields).length === 0) return start;
  const key = formPayloadKey(setting);
  if (key !== undefined) {
    assertFormShowsAll(shownContent(setting, start, key), start[key], setting.label, key);
    return { ...start, ...formPayload(setting, { ...compatValuesFromPayload(setting, start), ...normalizedChanges(setting, fields) }) };
  }
  const body: JsonRecord = { ...start };
  for (const field of setting.fields) {
    if (field.payloadKey !== undefined && hasOwn(fields, field.id)) changeKey(body, field, field.payloadKey, fields[field.id]);
  }
  return body;
}

function normalizedChanges(setting: AppleCompatSetting, changes: JsonRecord): JsonRecord {
  return Object.fromEntries(setting.fields.filter((field) => hasOwn(changes, field.id)).map((field) => [field.id, normalizeFieldValue(field, changes[field.id])]));
}

function changeKey(body: JsonRecord, field: AppleCompatField, key: string, change: unknown): void {
  const normalized = change === undefined ? undefined : normalizeFieldValue(field, change);
  const value = normalized === undefined ? undefined
    : field.kind === "object-list" ? changedObjectListRows(field, body[key], normalized, fieldValueFromPayload, payloadValueFromField)
      : payloadValueFromField(field, normalized);
  if (value === undefined || value === "") delete body[key];
  else body[key] = value;
}
