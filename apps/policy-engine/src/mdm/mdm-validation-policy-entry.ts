/** Validates policy identities, lifecycle state, schema, and dependencies. */
import type { ValidateFunction } from "ajv";
import type { MdmPolicySource, MdmValidationIssue } from "./mdm-types.js";
import { error, schemaIssues } from "./mdm-validation-data.js";
import { validatePolicyComposition } from "./mdm-validation-policy-composition.js";
import { generatedPolicyName, type ConfigurationTemplate, type MdmPolicyEntry } from "./mdm-validation-policy.js";
import { validatePolicySettings } from "./mdm-validation-policy-settings.js";

export function validatePolicySources(
  policies: MdmPolicyEntry[],
  templates: Map<string, ConfigurationTemplate>,
  controlIds: Set<string>,
  validateSchema: ValidateFunction,
  issues: MdmValidationIssue[],
): void {
  const policyIds = new Set<string>();
  const generatedNames = new Set<string>();
  // A source that breaks the schema gets only its schema errors: the other checks rely on its fields.
  const wellFormed = policies.filter((entry) => {
    if (validateSchema(entry.source)) return true;
    issues.push(...schemaIssues(entry.path, validateSchema.errors ?? []));
    const id = (entry.source as Partial<MdmPolicySource> | null)?.policy_id;
    if (typeof id === "string") policyIds.add(id);
    return false;
  });
  for (const entry of wellFormed) validatePolicyEntry(entry, templates, controlIds, policyIds, generatedNames, issues);
  validateDependencies(wellFormed, policyIds, issues);
  validatePolicyComposition(wellFormed, issues);
  reportUnprovenControls(wellFormed, issues);
}

/** A control is claimed when it is listed, and proven only when a setting of the policy or of its dependencies names it. */
function reportUnprovenControls(policies: MdmPolicyEntry[], issues: MdmValidationIssue[]): void {
  const byId = new Map(policies.map(({ source }) => [source.policy_id, source]));
  const configured = (source: MdmPolicySource, seen: Set<string>): string[] => {
    if (seen.has(source.policy_id)) return [];
    seen.add(source.policy_id);
    const inherited = source.dependencies.flatMap((id) => {
      const dependency = byId.get(id);
      return dependency === undefined ? [] : configured(dependency, seen);
    });
    return [...source.settings.flatMap((setting) => setting.control_ids), ...inherited];
  };
  for (const { path, source } of policies) {
    const proven = new Set(configured(source, new Set()));
    for (const control of source.controls) {
      if (!proven.has(control)) issues.push(error(path, `lists ${control}, but no setting of this policy or its dependencies configures it`));
    }
  }
}

function validatePolicyEntry(
  { path, source }: MdmPolicyEntry,
  templates: Map<string, ConfigurationTemplate>,
  controlIds: Set<string>,
  policyIds: Set<string>,
  generatedNames: Set<string>,
  issues: MdmValidationIssue[],
): void {
  reportDuplicatePolicy(path, source.policy_id, policyIds, issues);
  validateControlReferences(path, source, controlIds, issues);
  validatePolicyLifecycle(path, source, issues);
  reportDuplicateGeneratedName(path, source, generatedNames, issues);
  validatePolicySettings(path, source, templates, issues);
}

function reportDuplicatePolicy(path: string, policyId: string, policyIds: Set<string>, issues: MdmValidationIssue[]): void {
  if (policyIds.has(policyId)) issues.push(error(path, `duplicate policy ID ${policyId}`));
  policyIds.add(policyId);
}

function validateControlReferences(path: string, source: MdmPolicySource, controlIds: Set<string>, issues: MdmValidationIssue[]): void {
  for (const control of [...source.controls, ...source.settings.flatMap((setting) => setting.control_ids)]) {
    if (!controlIds.has(control)) issues.push(error(path, `unknown control reference ${control}`));
  }
}

function validatePolicyLifecycle(path: string, source: MdmPolicySource, issues: MdmValidationIssue[]): void {
  if (source.production_ready) issues.push(error(path, "reference sources must not claim production readiness"));
  if (source.status === "active" && (source.rings.length !== 1 || source.rings[0] !== "LAB")) issues.push(error(path, "active sources may initially generate LAB only"));
  if (source.status !== "active" && source.settings.length > 0) issues.push(error(path, `${source.status} sources must not contain deployable settings`));
}

function reportDuplicateGeneratedName(path: string, source: MdmPolicySource, names: Set<string>, issues: MdmValidationIssue[]): void {
  const name = generatedPolicyName(source);
  if (names.has(name)) issues.push(error(path, `duplicate generated name ${name}`));
  names.add(name);
}

function validateDependencies(policies: MdmPolicyEntry[], policyIds: Set<string>, issues: MdmValidationIssue[]): void {
  for (const { path, source } of policies) {
    for (const dependency of source.dependencies) {
      if (!policyIds.has(dependency)) issues.push(error(path, `unknown policy dependency ${dependency}`));
    }
  }
}
