/** Loads the question catalogue and runs its gate: structure, field validation against the Relution catalogue, and question budgets. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import type { RelutionTemplateBundle } from "../contracts/template.js";
import { assertAssuranceMappingSchema } from "./assurance-mapping-schema.js";
import {
  ATTESTATION_ANSWERS,
  INSTITUTION_KIND,
  UNIVERSAL_ANSWERS,
  WIZARD_CATALOGUES,
  WIZARD_MODES,
  type ProtectionLevel,
  type QuestionCatalog,
  type QuestionMappingState,
  type QuestionRecord,
  type QuestionSet,
  type WizardMode,
} from "./question-contracts.js";
import { answerSets, questionUnits } from "./question-session.js";

const DEFAULT_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DEFAULT_QUESTION_CATALOG_PATH = "example/recommendation-coverage/question-catalog.json";
/** The packaged question catalogue; callers that cache it watch this file's mtime. */
export const DEFAULT_QUESTION_CATALOG_FILE = resolve(DEFAULT_ROOT, DEFAULT_QUESTION_CATALOG_PATH);
const QUICK_UNIT_BUDGET = 30;
const NORMAL_UNIT_BUDGET = 80;
// Windows has about five times the items of any other kind, and each setting that a second source repeats is asked in
// normal mode; the owner raised its budget on 2026-11-17.
const NORMAL_UNIT_BUDGET_BY_KIND: Readonly<Record<string, number>> = { windows: 100 };
const LEVELS: readonly ProtectionLevel[] = ["essential", "managed", "high"];

interface QuestionCatalogReport {
  readonly items: number;
  readonly drafts: number;
  readonly byMapping: Readonly<Record<QuestionMappingState, number>>;
  /** Device kind id → mode → questions asked for protection need raised and level managed. */
  /** Records of the institution questionnaire; its questions have no budget. */
  readonly institutionItems: number;
  readonly unitsByKind: Readonly<Record<string, Readonly<Record<WizardMode, number>>>>;
}

export function loadQuestionCatalog(path?: string): QuestionCatalog {
  const resolved = path === undefined ? DEFAULT_QUESTION_CATALOG_FILE : resolve(path);
  if (!existsSync(resolved)) throw new Error(`Question catalogue not found: ${resolved}. Generate it with the question catalogue builder under tools/ first.`);
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(resolved, "utf8")); } catch (error) { throw new Error(`Question catalogue is not valid JSON: ${resolved} (${error instanceof Error ? error.message : String(error)})`); }
  const catalog = parsed as Partial<Record<keyof QuestionCatalog, unknown>> | null;
  if (typeof catalog !== "object" || catalog === null || catalog.schemaVersion !== 1
    || !["catalogues", "deviceKinds", "bundles", "items"].every((key) => Array.isArray(catalog[key as keyof QuestionCatalog]))) {
    throw new Error(`Invalid question catalogue: ${resolved}`);
  }
  return parsed as QuestionCatalog;
}

function recordProblems(record: QuestionRecord, catalog: QuestionCatalog): string[] {
  const problems: string[] = [];
  const add = (message: string): number => problems.push(`${record.item}: ${message}`);
  const ids = record.answers.map((answer) => answer.id);
  if (new Set(ids).size !== ids.length) add("answer ids are not unique");
  if (!WIZARD_CATALOGUES.includes(record.catalogue) || !catalog.catalogues.some((entry) => entry.id === record.catalogue)) add(`unknown catalogue ${record.catalogue}`);
  if (!WIZARD_MODES.includes(record.askIn)) add(`unknown askIn ${String(record.askIn)}`);
  for (const kind of record.kinds) if (!catalog.deviceKinds.some((entry) => entry.id === kind)) add(`unknown device kind ${kind}`);
  if (record.benchmark !== undefined && record.kinds.length > 0 && !catalog.deviceKinds.some((kind) => kind.benchmarks.some((entry) => entry.id === record.benchmark))) add(`unknown benchmark ${record.benchmark}`);
  const required = record.kind === "attestation" ? ATTESTATION_ANSWERS : ["comply", "deviate"];
  for (const id of required) if (!ids.includes(id)) add(`answer ${id} is missing`);
  if (record.kind === "parameter" && record.parameter === undefined) add("a parameter item needs a parameter");
  for (const level of LEVELS) if (!ids.includes(record.recommended[level])) add(`recommended ${level} answer ${String(record.recommended[level])} is not an option`);
  const comply = record.answers.find((answer) => answer.id === "comply");
  if (record.kind !== "attestation" && (record.mapping === "exact" || record.mapping === "verified") && (comply?.sets ?? []).length === 0) add(`mapping ${record.mapping} needs sets on the comply answer`);
  return problems;
}

function structuralProblems(catalog: QuestionCatalog, bundle: RelutionTemplateBundle): string[] {
  const problems: string[] = [];
  const records = new Map<string, QuestionRecord>();
  for (const record of catalog.items) {
    if (records.has(record.item)) problems.push(`${record.item}: duplicate item`);
    records.set(record.item, record);
  }
  for (const kind of catalog.deviceKinds) if (kind.platform !== "" && !bundle.platforms.includes(kind.platform)) problems.push(`device kind ${kind.id}: platform ${kind.platform} is not in the template bundle`);
  for (const record of catalog.items) {
    problems.push(...recordProblems(record, catalog));
    for (const other of record.sameAs) if (!records.has(other.replace(/#part$/u, ""))) problems.push(`${record.item}: sameAs ${other} does not exist`);
  }
  const bundleIds = new Set<string>();
  for (const entry of catalog.bundles) {
    const add = (message: string): number => problems.push(`bundle ${entry.id}: ${message}`);
    if (bundleIds.has(entry.id) || records.has(entry.id)) add("id is not unique");
    bundleIds.add(entry.id);
    if (!WIZARD_MODES.includes(entry.askIn)) add(`unknown askIn ${String(entry.askIn)}`);
    const members = entry.items.flatMap((item) => { const record = records.get(item); if (record === undefined) add(`member ${item} does not exist`); return record === undefined ? [] : [record]; });
    const answerIds = entry.answers.map((answer) => answer.id);
    for (const level of LEVELS) if (!answerIds.includes(entry.recommended[level])) add(`recommended ${level} answer ${String(entry.recommended[level])} is not an option`);
    const offers = (item: string, id: string): boolean => (UNIVERSAL_ANSWERS as readonly string[]).includes(id) || (records.get(item)?.answers.some((answer) => answer.id === id) ?? false);
    for (const answer of entry.answers) {
      for (const member of members) if (!offers(member.item, answer.applyPer?.[member.item] ?? answer.apply)) add(`answer ${answer.id} gives ${member.item} the unknown answer ${answer.applyPer?.[member.item] ?? answer.apply}`);
      for (const item of Object.keys(answer.applyPer ?? {})) if (!entry.items.includes(item)) add(`answer ${answer.id} applyPer names ${item}, which is not a member`);
    }
  }
  return problems;
}

/** Validates every set (and every parameter value) of every answer for the platform of each device kind the item applies to. */
function setProblems(catalog: QuestionCatalog, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog): string[] {
  const problems: string[] = [];
  const check = (record: QuestionRecord, answerId: string, set: QuestionSet, kind: string, platform: string, note = ""): void => {
    try { assertAssuranceMappingSchema(set, set.values, platform, bundle, appleSchema); } catch (error) {
      problems.push(`${record.item} ${answerId} ${set.family}:${set.target} on ${kind}${note}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  for (const record of catalog.items) {
    const platforms = record.kinds.flatMap((id) => { const kind = catalog.deviceKinds.find((entry) => entry.id === id); return kind === undefined ? [] : [{ id, platform: kind.platform }]; });
    for (const answer of record.answers) {
      for (const set of answer.sets ?? []) {
        const targets = platforms.filter((entry) => set.platform === undefined || set.platform === entry.platform);
        if (platforms.length > 0 && targets.length === 0) problems.push(`${record.item} ${answer.id}: set ${set.target} is limited to ${String(set.platform)}, which no device kind of the item uses`);
        for (const entry of targets) check(record, answer.id, set, entry.id, entry.platform);
      }
    }
    const values = [...(record.parameter?.allowedValues ?? []), ...(record.parameter?.defaultValue === undefined ? [] : [record.parameter.defaultValue])];
    for (const entry of platforms) for (const value of values) {
      const first = answerSets(record, "comply", entry.platform, value)[0];
      if (first !== undefined) check(record, "comply", first, entry.id, entry.platform, ` with value ${JSON.stringify(value)}`);
    }
  }
  return problems;
}

function unitBudgets(catalog: QuestionCatalog): { readonly unitsByKind: QuestionCatalogReport["unitsByKind"]; readonly problems: string[] } {
  const problems: string[] = [];
  const unitsByKind: Record<string, Record<WizardMode, number>> = {};
  for (const kind of catalog.deviceKinds) {
    const file = {
      schemaVersion: 1 as const,
      devices: { kinds: [{ kind: kind.id }], serverRelease: catalog.serverRelease, protectionNeed: "raised" as const, protectionLevel: "managed" as const, catalogues: WIZARD_CATALOGUES.filter((id) => catalog.catalogues.some((entry) => entry.id === id)) },
      mode: "quick" as const, catalogDigests: {}, answers: {},
    };
    const count = (mode: WizardMode): number => questionUnits(catalog, file, mode).filter((unit) => unit.asked).length;
    const counts = { quick: count("quick"), normal: count("normal"), detailed: count("detailed") };
    unitsByKind[kind.id] = counts;
    if (kind.id === INSTITUTION_KIND) continue;
    if (counts.quick > QUICK_UNIT_BUDGET) problems.push(`${kind.id}: quick mode asks ${String(counts.quick)} questions, the budget is ${String(QUICK_UNIT_BUDGET)}`);
    const normalBudget = NORMAL_UNIT_BUDGET_BY_KIND[kind.id] ?? NORMAL_UNIT_BUDGET;
    if (counts.normal > normalBudget) problems.push(`${kind.id}: normal mode asks ${String(counts.normal)} questions, the budget is ${String(normalBudget)}`);
  }
  return { unitsByKind, problems };
}

/** The gate: every problem of the catalogue, and a report of its size. */
export function checkQuestionCatalog(catalog: QuestionCatalog, bundle: RelutionTemplateBundle, appleSchema: AppleSchemaCatalog): { readonly problems: string[]; readonly report: QuestionCatalogReport } {
  const structure = structuralProblems(catalog, bundle);
  // Sets, sameAs links and members are only safe to walk once the structure is sound; a missing set does not stop the walk.
  const sound = structure.every((problem) => problem.endsWith("needs sets on the comply answer"));
  const sets = sound ? setProblems(catalog, bundle, appleSchema) : [];
  const budgets = sound ? unitBudgets(catalog) : { unitsByKind: {}, problems: [] };
  const byMapping: Record<QuestionMappingState, number> = { verified: 0, exact: 0, candidate: 0, none: 0 };
  for (const record of catalog.items) byMapping[record.mapping] += 1;
  return {
    problems: [...structure, ...sets, ...budgets.problems],
    report: { items: catalog.items.length, institutionItems: catalog.items.filter((record) => record.kinds.includes(INSTITUTION_KIND)).length, drafts: catalog.items.filter((record) => record.draft).length, byMapping, unitsByKind: budgets.unitsByKind },
  };
}
