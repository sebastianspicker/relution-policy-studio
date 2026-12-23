/** Evaluates Apple schema and mobileconfig recommendation mappings. */
import { storedCompatValues } from "../apple/apple-compat-values.js";
import { APPLE_COMPAT_SETTINGS } from "../apple/apple-compat-settings.js";
import { findAppleSchemaEntry } from "../apple/apple-schema-catalog-access.js";
import { storedAppleSchemaValues } from "../apple/apple-schema-body.js";
import { storedPayloadType } from "../apple/apple-stored-payload.js";
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import type { RecommendationRulesetMapping } from "./recommendation-types.js";
import { configurationCandidates, isSwitchedOn } from "./compliance-configurations.js";
import type { ComplianceMappingResult, JsonRecord } from "./compliance-types.js";
import { mappingValuesMatch } from "./compliance-value-matching.js";
import { determineMappingStatus, mappingResult, unsupportedMapping } from "./compliance-mapping-result.js";

export function evaluateAppleSchemaMapping(
  schemaId: string,
  mapping: RecommendationRulesetMapping,
  expectedValues: JsonRecord,
  configurations: JsonRecord[],
  appleSchema: AppleSchemaCatalog,
): ComplianceMappingResult {
  const entry = findAppleSchemaEntry(appleSchema, schemaId);
  if (entry === undefined || entry.kind !== "profile") return unsupportedMapping("apple-schema-profile", schemaId, expectedValues);
  const candidates = configurationCandidates(configurations, (details) => storedPayloadType(details) === entry.identifier);
  const matching = candidates.filter((candidate) => isSwitchedOn(candidate) && mappingValuesMatch(mapping, expectedValues, storedAppleSchemaValues(candidate.details, entry)));
  return mappingResult("apple-schema-profile", schemaId, expectedValues, matching, candidates, determineMappingStatus(matching.length, candidates.length));
}

export function evaluateAppleCompatMapping(
  payloadType: string,
  mapping: RecommendationRulesetMapping,
  expectedValues: JsonRecord,
  configurations: JsonRecord[],
): ComplianceMappingResult {
  const setting = APPLE_COMPAT_SETTINGS.find((candidate) => candidate.payloadType === payloadType);
  if (setting === undefined) return unsupportedMapping("apple-mobileconfig", payloadType, expectedValues);
  const candidates = configurationCandidates(configurations, (details) => storedPayloadType(details) === setting.payloadType);
  const matching = candidates.filter((candidate) => isSwitchedOn(candidate) && mappingValuesMatch(mapping, expectedValues, storedCompatValues(candidate.details, setting)));
  return mappingResult("apple-mobileconfig", payloadType, expectedValues, matching, candidates, determineMappingStatus(matching.length, candidates.length));
}
