/** Verdict per applicable (device kind, item), computed from the built configurations rather than from the answers alone. */
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";
import type { BuiltDepartment, BuiltPolicy } from "./answers-build.js";
import { currentAssuranceMappingValues } from "./assurance-mapping-target.js";
import type { RecommendationRulesetMapping } from "./recommendation-contracts.js";
import { mappingValuesMatch } from "./compliance-value-matching.js";
import {
  VERDICT_POINTS,
  type ItemVerdict,
  type QuestionCatalog,
  type QuestionRecord,
  type QuestionSet,
  type WizardAnswer,
  type WizardAnswersFile,
  type WizardVerdict,
} from "./question-contracts.js";
import { answerSets, applicablePairs, effectiveAnswer, pointerGet } from "./question-session.js";

const ATTESTED: Readonly<Record<string, WizardVerdict>> = { "in-place": "attested", planned: "planned", "not-in-place": "not-in-place" };

function currentValues(configurations: readonly JsonRecord[], set: QuestionSet, appleSchema: AppleSchemaCatalog): JsonRecord | undefined {
  try { return currentAssuranceMappingValues(configurations, set, appleSchema); } catch { return undefined; }
}

/** True when the built policy holds every set; a stricter value counts through the record's ordered constraints. */
function builtMeets(sets: readonly QuestionSet[], record: QuestionRecord, configurations: readonly JsonRecord[], appleSchema: AppleSchemaCatalog): boolean {
  return sets.length > 0 && sets.every((set) => {
    const current = currentValues(configurations, set, appleSchema);
    if (current === undefined) return false;
    // The matcher reads dotted paths and knows only ordered and containsAll constraints; "equals" is covered by the values.
    const constraints: NonNullable<RecommendationRulesetMapping["constraints"]> = [];
    for (const entry of record.constraints ?? []) {
      if ((entry.operator === "atLeast" || entry.operator === "atMost" || entry.operator === "containsAll") && pointerGet(set.values, entry.path) !== undefined) {
        constraints.push({ path: entry.path.split("/").slice(1).join("."), operator: entry.operator, value: entry.value });
      }
    }
    return mappingValuesMatch({ kind: set.family, ...(constraints.length === 0 ? {} : { constraints }) }, set.values, current);
  });
}

/** True when no field the item constrains is present in the built policy, so the platform default decides. */
function leavesDefault(sets: readonly QuestionSet[], record: QuestionRecord, configurations: readonly JsonRecord[], appleSchema: AppleSchemaCatalog): boolean {
  return sets.every((set) => {
    const current = currentValues(configurations, set, appleSchema);
    const paths = (record.constraints ?? []).length > 0 ? record.constraints!.map((entry) => entry.path) : Object.keys(set.values).map((key) => `/${key}`);
    return current === undefined || paths.every((path) => pointerGet(current, path) === undefined);
  });
}

function verdictOf(record: QuestionRecord, answer: WizardAnswer | undefined, sets: readonly QuestionSet[], configurations: readonly JsonRecord[], appleSchema: AppleSchemaCatalog): WizardVerdict {
  if (answer === undefined || answer.answer === "later") return "unanswered";
  if (answer.answer === "na" || answer.answer === "not-relevant") return "not-applicable";
  // "in-place" on a setting item: the system or another function does it on this device kind, attested with a reason.
  if (record.kind === "attestation" || answer.answer === "in-place") return ATTESTED[answer.answer] ?? "unanswered";
  if (builtMeets(sets, record, configurations, appleSchema)) return "met";
  if (record.defaultMeets === true && leavesDefault(sets, record, configurations, appleSchema)) return "met-by-default";
  return answer.answer === "deviate" ? "deviation" : "cannot-build";
}

/** One verdict per applicable item, and per department for a kind with departments (read from what a device of that department gets). */
export function computeVerdicts(catalog: QuestionCatalog, file: WizardAnswersFile, policies: readonly BuiltPolicy[], appleSchema: AppleSchemaCatalog, departments: readonly BuiltDepartment[] = []): ItemVerdict[] {
  return applicablePairs(catalog, file.devices).flatMap(({ kind, record }) => {
    const ids = file.devices.kinds.find((choice) => choice.kind === kind)?.departments?.map((entry) => entry.id) ?? [];
    return (ids.length === 0 ? [undefined] : ids).map((department) => verdictFor(catalog, file, kind, department, record, policies, departments, appleSchema));
  });
}

function verdictFor(catalog: QuestionCatalog, file: WizardAnswersFile, kind: string, department: string | undefined, record: QuestionRecord, policies: readonly BuiltPolicy[], departments: readonly BuiltDepartment[], appleSchema: AppleSchemaCatalog): ItemVerdict {
  const answer = effectiveAnswer(file, kind, department, record.item);
  const platform = catalog.deviceKinds.find((entry) => entry.id === kind)?.platform ?? "";
  const configurations = (department === undefined ? policies.find((policy) => policy.kind === kind && policy.department === undefined) : departments.find((entry) => entry.kind === kind && entry.department === department))?.configurations ?? [];
  // The comply sets carry the asked state; a chosen value replaces the parameter only when the user complied with it.
  const value = answer?.answer === "comply" || answer?.answer === "stricter" ? answer.value : undefined;
  const verified = file.verified?.[kind]?.[record.item]?.result;
  const verdict = verdictOf(record, answer, answerSets(record, "comply", platform, value), configurations, appleSchema);
  return {
    kind, ...(department === undefined ? {} : { department }), item: record.item, catalogue: record.catalogue, strength: record.strength, verdict, points: VERDICT_POINTS[verdict],
    ...(verified === undefined ? {} : { verified }),
    ...(answer === undefined ? {} : { by: answer.by }),
    ...(answer?.reason === undefined ? {} : { reason: answer.reason }),
  };
}
