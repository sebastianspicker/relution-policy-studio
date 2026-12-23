/** Builds one in-memory policy workspace per chosen device kind from an answers file; writes nothing. */
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import type { RelutionTemplateBundle } from "../contracts/template.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";
import { createWorkspaceExportReport, createWorkspaceMetadata, createWorkspacePolicyEntry } from "../workspace/workspace-model.js";
import { validateWorkspace } from "../workspace/workspace-validation.js";
import type { PolicyWorkspace } from "../workspace/types.js";
import { assuranceCreationOptions } from "./assurance-deterministic-values.js";
import { assertAssuranceMappingSchema } from "./assurance-mapping-schema.js";
import { applyAssuranceMappingValues, assuranceMappingKey } from "./assurance-mapping-target.js";
import type { QuestionCatalog, QuestionRecord, WizardAnswersFile } from "./question-contracts.js";
import { combineLayers, layerProblems, splitLayers, type MergedMap } from "./answers-layers.js";
import { answerSets, applicablePairs, effectiveAnswer, leaves, pointerSet, strictestValue } from "./question-session.js";

/** One policy file: the only policy of a kind, or the base (no `department`) or a department package of a kind with departments. */
export interface BuiltPolicy { readonly kind: string; readonly department?: string; readonly name: string; readonly workspace: PolicyWorkspace; readonly configurations: JsonRecord[] }
/** What a device of a department gets: its base and its package combined. Verdicts are read from this. */
export interface BuiltDepartment { readonly kind: string; readonly department: string; readonly configurations: JsonRecord[] }
/** Two items write different values to one field and neither is stricter. */
interface BuildConflict { readonly kind: string; readonly field: string; readonly items: readonly [string, string]; readonly values: readonly [unknown, unknown] }
interface BuildResult { readonly policies: BuiltPolicy[]; readonly departments: BuiltDepartment[]; readonly conflicts: BuildConflict[]; readonly errors: string[] }

interface Owner { readonly item: string; readonly value: unknown; readonly record: QuestionRecord }

interface KindBuild { readonly policies: BuiltPolicy[]; readonly departments: BuiltDepartment[]; readonly conflicts: BuildConflict[]; readonly errors: string[] }

/** The merged field values of one device kind, or of one department of it (the kind's answers with the department's on top). */
function mergeKind(catalog: QuestionCatalog, file: WizardAnswersFile, kindId: string, department: string | undefined, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog): { merged: MergedMap; conflicts: BuildConflict[]; errors: string[] } {
  const platform = catalog.deviceKinds.find((entry) => entry.id === kindId)!.platform;
  const label = department === undefined ? kindId : `${kindId}/${department}`;
  const conflicts: BuildConflict[] = [];
  const errors: string[] = [];
  const merged: MergedMap = new Map();
  const owners = new Map<string, Owner[]>();

  for (const { kind, record } of applicablePairs(catalog, file.devices)) {
    const answer = effectiveAnswer(file, kindId, department, record.item);
    if (kind !== kindId || answer === undefined || (answer.answer !== "comply" && answer.answer !== "stricter")) continue;
    if (record.kind === "attestation" || (record.mapping !== "exact" && record.mapping !== "verified")) continue;
    for (const set of answerSets(record, answer.answer, platform, answer.value)) {
      try { assertAssuranceMappingSchema(set, set.values, platform, bundle, appleSchema); } catch (error) {
        errors.push(`${label} ${record.item}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      // Windows custom settings are one configuration per name; every other type is one configuration per policy.
      const key = `${assuranceMappingKey(set)}${set.target === "WINDOWS_CUSTOM_CSP" && typeof set.values.name === "string" ? `:${set.values.name}` : ""}`;
      const target = merged.get(key) ?? { mapping: { family: set.family, target: set.target, values: {}, ...(set.instanceId === undefined ? {} : { instanceId: set.instanceId }) }, values: {} };
      merged.set(key, target);
      for (const [pointer, value] of leaves(set.values)) {
        const incoming: Owner = { item: record.item, value, record };
        const fieldKey = `${key}${pointer}`;
        const earlier = owners.get(fieldKey) ?? [];
        // Every item that writes the field is asked, so the outcome does not depend on their order.
        const agreed = strictestValue([...earlier, incoming], pointer);
        if (agreed === undefined) {
          const against = earlier.find((owner) => strictestValue([owner, incoming], pointer) === undefined) ?? earlier[0]!;
          conflicts.push({ kind: label, field: `${set.target}${pointer}`, items: [against.item, record.item], values: [against.value, value] });
          continue;
        }
        owners.set(fieldKey, [...earlier, incoming]);
        pointerSet(target.values, pointer, agreed.value);
      }
    }
  }
  return { merged, conflicts, errors };
}

function applyMerged(merged: MergedMap, configurations: JsonRecord[], bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog, options: ReturnType<typeof assuranceCreationOptions>, label: string): string[] {
  const errors: string[] = [];
  for (const { mapping, values } of merged.values()) {
    try { applyAssuranceMappingValues(configurations, mapping, values, bundle, appleSchema, options); } catch (error) {
      errors.push(`${label} ${assuranceMappingKey(mapping)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return errors;
}

function buildPolicy(kindId: string, department: string | undefined, platform: string, name: string, merged: MergedMap, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog, now: number): { policy: BuiltPolicy; errors: string[] } {
  const label = department === undefined ? kindId : `${kindId}/${department}`;
  const options = assuranceCreationOptions(department === undefined ? `wizard:${kindId}` : `wizard:${kindId}:${department}`, now);
  const uuid = options.uuidFactory!(); const versionUuid = options.uuidFactory!();
  const configurations: JsonRecord[] = [];
  const policy = createWorkspacePolicyEntry({ uuid, versionUuid, now, name, platform, description: "", configurations });
  const workspace: PolicyWorkspace = { metadata: createWorkspaceMetadata(bundle.serverVersion), report: createWorkspaceExportReport([{ uuid, name }]), policies: [policy] };
  const errors = applyMerged(merged, configurations, bundle, appleSchema, options, label);
  for (const issue of validateWorkspace(workspace, bundle).errors) errors.push(`${label} ${issue.path}: ${issue.message}`);
  return { policy: { kind: kindId, ...(department === undefined ? {} : { department }), name, workspace, configurations }, errors };
}

function buildKind(catalog: QuestionCatalog, file: WizardAnswersFile, kindId: string, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog, now: number): KindBuild {
  const deviceKind = catalog.deviceKinds.find((entry) => entry.id === kindId)!;
  const choice = file.devices.kinds.find((entry) => entry.kind === kindId)!;
  const name = choice.name ?? deviceKind.label;
  const departments = choice.departments ?? [];
  if (departments.length === 0) {
    const single = mergeKind(catalog, file, kindId, undefined, bundle, appleSchema);
    const built = buildPolicy(kindId, undefined, deviceKind.platform, name, single.merged, bundle, appleSchema, now);
    return { policies: [built.policy], departments: [], conflicts: single.conflicts, errors: [...single.errors, ...built.errors] };
  }
  const own = new Map(departments.map((department) => [department.id, mergeKind(catalog, file, kindId, department.id, bundle, appleSchema)]));
  const { base, packages } = splitLayers(new Map(Array.from(own, ([id, entry]) => [id, entry.merged])));
  const baseBuilt = buildPolicy(kindId, undefined, deviceKind.platform, `${name} – base`, base, bundle, appleSchema, now);
  const result: KindBuild = {
    policies: [baseBuilt.policy], departments: [], conflicts: [...own.values()].flatMap((entry) => entry.conflicts),
    errors: [...[...own.values()].flatMap((entry) => entry.errors), ...baseBuilt.errors],
  };
  for (const department of departments) {
    const pack = packages.get(department.id)!;
    const built = buildPolicy(kindId, department.id, deviceKind.platform, `${name} – ${department.name}`, pack, bundle, appleSchema, now);
    const effective: JsonRecord[] = [];
    const label = `${kindId}/${department.id}`;
    result.policies.push(built.policy);
    result.errors.push(...built.errors, ...layerProblems(label, own.get(department.id)!.merged, base, pack),
      ...applyMerged(combineLayers(base, pack), effective, bundle, appleSchema, assuranceCreationOptions(`wizard:${kindId}:${department.id}:effective`, now), label));
    result.departments.push({ kind: kindId, department: department.id, configurations: effective });
  }
  return result;
}

/** Policies, conflicts and errors for every chosen device kind; the stricter value wins where both items carry an ordered constraint. A kind without a platform builds nothing; a kind with departments builds a base and one package per department. */
export function buildFromAnswers(catalog: QuestionCatalog, file: WizardAnswersFile, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog, now = 0): BuildResult {
  const kinds = [...new Set(file.devices.kinds.map((choice) => choice.kind))].filter((kind) => catalog.deviceKinds.some((entry) => entry.id === kind && entry.platform !== ""));
  const built = kinds.map((kind) => buildKind(catalog, file, kind, bundle, appleSchema, now));
  return { policies: built.flatMap((entry) => entry.policies), departments: built.flatMap((entry) => entry.departments), conflicts: built.flatMap((entry) => entry.conflicts), errors: built.flatMap((entry) => entry.errors) };
}
