/** Creates Apple schema profile configuration envelopes and preserves their editor metadata. */
import { plistValueFromUnknown } from "./plist-values.js";
import type { PlistValue } from "./plist-types.js";
import { hasOwn } from "./apple-compat-value-primitives.js";
import { appleProfileMetadata, createAppleProfileConfiguration, createAppleProfileDetails } from "./apple-profile.js";
import { CUSTOM_SETTINGS_ID } from "./apple-schema-custom-settings.js";
import { isEmptyOptionalAppleSchemaValue } from "./apple-schema-optional-values.js";
import { appleSchemaPayloadFromValues, appleSchemaPayloadValue } from "./apple-schema-payload.js";
import { appleSchemaValuesFromPayloadBody, extractAppleSchemaValues, schemaListValue } from "./apple-schema-payload-values.js";
import { normalizeAppleSchemaValues } from "./apple-schema-normalization.js";
import { assertFormShowsAll, storedPayloadBody } from "./apple-stored-payload.js";
import type { AppleSchemaEntry, AppleSchemaProfileCreateOptions, AppleSchemaValues } from "./apple-schema-types.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";

const PROFILE_IDENTIFIER_PREFIX = "io.rexp-studio.apple-schema";

export function createAppleSchemaProfileConfiguration(
  entry: AppleSchemaEntry,
  values: AppleSchemaValues = {},
  options: AppleSchemaProfileCreateOptions = {},
): JsonRecord {
  return createAppleProfileConfiguration(() => createAppleSchemaProfileDetails(entry, values, undefined, undefined, options), options);
}

/**
 * Applies changed values to a profile of this entry and leaves every other payload key as it is. A value of undefined
 * removes an optional key.
 */
export function updateAppleSchemaProfileDetails(
  details: JsonRecord,
  entry: AppleSchemaEntry,
  changes: AppleSchemaValues,
  options: Pick<AppleSchemaProfileCreateOptions, "uuidFactory"> = {},
): JsonRecord {
  const stored = appleProfileMetadata(details)?.schemaId === entry.id ? storedPayloadBody(details) : undefined;
  const values = { ...extractAppleSchemaValues(details, entry), ...changes };
  const body = stored === undefined ? undefined : changedSchemaBody(entry, stored, values, changes);
  return createAppleSchemaProfileDetails(entry, values, details, body, options);
}

function changedSchemaBody(entry: AppleSchemaEntry, stored: JsonRecord, values: AppleSchemaValues, changes: AppleSchemaValues): JsonRecord {
  const body: JsonRecord = { ...stored };
  if (entry.id === CUSTOM_SETTINGS_ID) {
    assertFormShowsAll(appleSchemaPayloadFromValues(entry, appleSchemaValuesFromPayloadBody(entry, stored)).PayloadContent, stored.PayloadContent, entry.title, "PayloadContent");
    return { ...body, ...appleSchemaPayloadFromValues(entry, values) };
  }
  for (const field of entry.fields.filter((candidate) => hasOwn(changes, candidate.path))) {
    const value = changes[field.path];
    if (field.kind === "list") assertFormShowsAll(schemaListValue(stored[field.payloadKey]), stored[field.payloadKey], entry.title, field.payloadKey);
    if (field.required && field.kind === "json" && value === "") throw new Error(`"${field.payloadKey}" is required.`);
    if (!field.required && isEmptyOptionalAppleSchemaValue(field, value)) delete body[field.payloadKey];
    else body[field.payloadKey] = appleSchemaPayloadValue(field, value ?? field.defaultValue);
  }
  return body;
}

/** Creates the envelope. `payloadBody` is written as it stands; without it the payload is built from the values. */
export function createAppleSchemaProfileDetails(
  entry: AppleSchemaEntry,
  values: AppleSchemaValues,
  previousDetails?: JsonRecord,
  payloadBody?: JsonRecord,
  options: Pick<AppleSchemaProfileCreateOptions, "uuidFactory"> = {},
): JsonRecord {
  const normalizedValues = normalizeAppleSchemaValues(entry, values);
  const body = payloadBody ?? appleSchemaPayloadFromValues(entry, normalizedValues);
  return createAppleProfileDetails({
    ...(previousDetails === undefined ? {} : { previousDetails }),
    title: entry.title,
    itemId: entry.id,
    payloadType: entry.identifier,
    identifierPrefix: PROFILE_IDENTIFIER_PREFIX,
    ...(options.uuidFactory === undefined ? {} : { uuidFactory: options.uuidFactory }),
    createPayload: (_previousMeta, identifiers) => appleSchemaProfilePayload(entry, body, identifiers.payloadUuid, identifiers.payloadIdentifier),
    createMetadata: (_previousMeta, identifiers) => ({ schemaId: entry.id, schemaKind: entry.kind, sourcePath: entry.sourcePath, values: normalizedValues, profileUuid: identifiers.profileUuid, payloadUuid: identifiers.payloadUuid }),
    additionalDetails: { mobileConfigSignatureState: "unsigned" },
  });
}

function appleSchemaProfilePayload(entry: AppleSchemaEntry, body: JsonRecord, payloadUuid: string, payloadIdentifier: string): Record<string, PlistValue> {
  return {
    ...plistValueFromUnknown(body) as Record<string, PlistValue>,
    PayloadDisplayName: entry.title,
    PayloadIdentifier: payloadIdentifier,
    PayloadType: entry.identifier,
    PayloadUUID: payloadUuid,
    PayloadVersion: 1,
  };
}
