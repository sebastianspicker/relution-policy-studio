/** Applies Apple schema and compatibility compliance mappings. */
import {
  createAppleCompatConfiguration,
  extractAppleCompatValues,
  findAppleCompatSettingForDetails,
  storedCompatValues,
  updateAppleCompatDetails,
} from "../apple/apple-compat-values.js";
import { APPLE_COMPAT_SETTINGS } from "../apple/apple-compat-settings.js";
import {
  createAppleSchemaProfileConfiguration,
  updateAppleSchemaProfileDetails,
} from "../apple/apple-schema-profile-details.js";
import { extractAppleSchemaValues, storedAppleSchemaValues } from "../apple/apple-schema-body.js";
import { findAppleSchemaEntry, findAppleSchemaProfileForDetails } from "../apple/apple-schema-catalog-access.js";
import { storedPayloadType } from "../apple/apple-stored-payload.js";
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import { configurationCandidates, type ComplianceConfigurationCandidate } from "./compliance-configurations.js";
import { applyOrCreateConfiguration } from "./compliance-configuration-application.js";
import { deepMergePreservingExistingUuids, deepSubsetMatch } from "./compliance-deep-values.js";
import type { JsonRecord } from "./compliance-types.js";
import { asRecord } from "../platform/serialization/json-guards.js";
import type { AppleProfileCreateOptions } from "../apple/apple-profile.js";

export function applyAppleSchemaValues(
  configurations: JsonRecord[],
  schemaId: string,
  values: JsonRecord,
  appleSchema: AppleSchemaCatalog,
  createOptions: AppleProfileCreateOptions = {},
): void {
  const entry = findAppleSchemaEntry(appleSchema, schemaId);
  if (entry === undefined || entry.kind !== "profile") throw new Error(`Apple schema profile not found: ${schemaId}`);
  const candidates = editableCandidates(configurations, entry.identifier, entry.title, (details) => findAppleSchemaProfileForDetails(appleSchema, details)?.id === schemaId);
  applyOrCreateConfiguration({
    configurations,
    candidates,
    target: schemaId,
    targetLabel: "Apple schema configuration",
    ambiguityReason: "multiple matching Apple profiles exist",
    matches: (candidate) => deepSubsetMatch(values, storedAppleSchemaValues(candidate.details, entry)),
    updateCandidate: (candidateRecord) => {
      const details = asRecord(candidateRecord.details) ?? {};
      candidateRecord.details = updateAppleSchemaProfileDetails(details, entry, mergedChanges(extractAppleSchemaValues(details, entry), values), createOptions);
    },
    createCandidate: () => createAppleSchemaProfileConfiguration(entry, values, createOptions),
  });
}

export function applyAppleCompatValues(configurations: JsonRecord[], payloadType: string, values: JsonRecord, createOptions: AppleProfileCreateOptions = {}): void {
  const setting = APPLE_COMPAT_SETTINGS.find((candidate) => candidate.payloadType === payloadType);
  if (setting === undefined) throw new Error(`Apple mobileconfig payload type not found: ${payloadType}`);
  const candidates = editableCandidates(configurations, setting.payloadType, setting.label, (details) => findAppleCompatSettingForDetails(details)?.id === setting.id);
  applyOrCreateConfiguration({
    configurations,
    candidates,
    target: payloadType,
    targetLabel: "Apple mobileconfig configuration",
    ambiguityReason: "multiple matching Apple settings exist",
    matches: (candidate) => deepSubsetMatch(values, storedCompatValues(candidate.details, setting)),
    updateCandidate: (candidateRecord) => {
      const details = asRecord(candidateRecord.details) ?? {};
      candidateRecord.details = updateAppleCompatDetails(details, setting.id, mergedChanges(extractAppleCompatValues(details, setting), values), createOptions);
    },
    createCandidate: () => createAppleCompatConfiguration(setting.id, values, createOptions),
  });
}

/** The changed keys with their nested parts filled from the current values. */
export function mergedChanges(current: JsonRecord, values: JsonRecord): JsonRecord {
  const merged = deepMergePreservingExistingUuids(current, values);
  return Object.fromEntries(Object.keys(values).map((key) => [key, merged[key]]));
}

/** Profiles this editor can change. One of the same type from another source is named instead of getting a rival next to it. */
function editableCandidates(configurations: JsonRecord[], payloadType: string, title: string, isOwn: (details: JsonRecord) => boolean): ComplianceConfigurationCandidate[] {
  const sameType = configurationCandidates(configurations, (details) => storedPayloadType(details) === payloadType);
  const own = sameType.filter((candidate) => isOwn(candidate.details));
  const foreign = sameType.find((candidate) => !own.includes(candidate));
  if (own.length === 0 && foreign !== undefined) {
    throw new Error(`${foreign.reference.label} already holds a ${title} payload (${payloadType}) from another source. Change it there; a second payload of the same type would compete with it.`);
  }
  return own;
}
