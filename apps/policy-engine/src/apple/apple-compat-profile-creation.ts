/** Creates Apple compatibility configuration envelopes around a finished payload body. */
import type { JsonRecord } from "./apple-compat-types.js";
import { PROFILE_IDENTIFIER_PREFIX, type AppleCompatSetting } from "./apple-compat-types.js";
import { compatValuesFromPayload } from "./apple-compat-payload-values.js";
import { createAppleProfileDetails } from "./apple-profile.js";
import { jsonPayloadKeys } from "./plist-values.js";

export function createAppleCompatDetails(setting: AppleCompatSetting, body: JsonRecord, previousDetails?: JsonRecord, uuidFactory?: () => string): JsonRecord {
  return createAppleProfileDetails({
    ...(previousDetails === undefined ? {} : { previousDetails }),
    title: setting.label,
    itemId: setting.id,
    payloadType: setting.payloadType,
    identifierPrefix: PROFILE_IDENTIFIER_PREFIX,
    ...(uuidFactory === undefined ? {} : { uuidFactory }),
    createPayload: (_previousMeta, identifiers) => ({
      ...jsonPayloadKeys(body),
      PayloadDisplayName: setting.label,
      PayloadIdentifier: identifiers.payloadIdentifier,
      PayloadType: setting.payloadType,
      PayloadUUID: identifiers.payloadUuid,
      PayloadVersion: 1,
    }),
    createMetadata: (_previousMeta, identifiers) => ({ settingId: setting.id, values: compatValuesFromPayload(setting, body), profileUuid: identifiers.profileUuid, payloadUuid: identifiers.payloadUuid }),
  });
}
