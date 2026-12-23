/** `rexp wizard`: gate the question catalogue, create an answers file, and build policy files and a score from answers. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadAppleSchemaCatalog } from "../apple/apple-schema-catalog.js";
import { buildFromAnswers } from "../assurance/answers-build.js";
import { checkQuestionCatalog, loadQuestionCatalog } from "../assurance/question-catalog-loader.js";
import type { ProtectionLevel, ProtectionNeed, WizardAnswersFile, WizardDepartment, WizardMode, WizardScore } from "../assurance/question-contracts.js";
import { INSTITUTION_KIND, MANDATORY_UNMET_CAP, scoreGap, WIZARD_MODES } from "../assurance/question-contracts.js";
import { catalogChanged, scopeNotices, setAsideUnknownAnswers } from "../assurance/answers-upkeep.js";
import { applyDefaults, createEmptyAnswersFile, splitOpenItems, validateAnswersFile } from "../assurance/question-session.js";
import { loadTemplateBundle, packagedTemplateBundlePath } from "../assurance/template-bundle.js";
import { computeScore } from "../assurance/score.js";
import { computeVerdicts } from "../assurance/verdict.js";
import { writeWizardOutputs } from "../editor/wizard-outputs.js";
import type { ParsedArgs } from "./contracts.js";
import { cliError, optionalString, requireString } from "./cli-arg-values.js";
import { printJson, requireNewArchiveKey, writeJson } from "./cli-runtime.js";

const INIT_SERVER_RELEASE = "27.0.4";
const LEVELS: readonly ProtectionLevel[] = ["essential", "managed", "high"];
const NEEDS: readonly ProtectionNeed[] = ["normal", "raised"];

function choice<T extends string>(args: ParsedArgs, name: string, allowed: readonly T[], fallback: T): T {
  const value = optionalString(args, name) ?? fallback;
  return allowed.find((entry) => entry === value) ?? cliError(`--${name} must be one of: ${allowed.join(", ")}`);
}

function loadBundle(args: ParsedArgs, release: string): ReturnType<typeof loadTemplateBundle> {
  const path = optionalString(args, "bundle");
  return loadTemplateBundle(path ?? packagedTemplateBundlePath(release));
}

function checkCommand(args: ParsedArgs): void {
  const catalog = loadQuestionCatalog(optionalString(args, "catalog"));
  const { problems, report } = checkQuestionCatalog(catalog, loadBundle(args, catalog.serverRelease), loadAppleSchemaCatalog());
  if (problems.length > 0) process.exitCode = 1;
  if (args.options.json === true) { printJson({ ok: problems.length === 0, problems, report }); return; }
  for (const problem of problems) console.error(`PROBLEM ${problem}`);
  console.log(`Items ${String(report.items)}, drafts ${String(report.drafts)}; mapping verified ${String(report.byMapping.verified)}, exact ${String(report.byMapping.exact)}, candidate ${String(report.byMapping.candidate)}, none ${String(report.byMapping.none)}`);
  for (const [kind, units] of Object.entries(report.unitsByKind)) console.log(`${kind}: quick ${String(units.quick)}, normal ${String(units.normal)}, detailed ${String(units.detailed)} questions`);
  console.log(`Institution questionnaire: ${String(report.institutionItems)} items`);
  console.log(problems.length === 0 ? "Question catalogue: OK" : `Question catalogue: ${String(problems.length)} problem(s)`);
}

/** `--departments <kind>=<id>:<name>,<id>:<name>;<kind>=…`: the departments of each device kind. The id comes before the first colon. */
function parseDepartments(spec: string | undefined): Map<string, WizardDepartment[]> {
  const byKind = new Map<string, WizardDepartment[]>();
  for (const part of (spec ?? "").split(";").filter((entry) => entry.trim().length > 0)) {
    const [kind, list] = [part.slice(0, part.indexOf("=")).trim(), part.slice(part.indexOf("=") + 1)];
    if (part.indexOf("=") < 0 || kind.length === 0) cliError(`--departments expects <kind>=<id>:<name>,…; got "${part}"`);
    byKind.set(kind, list.split(",").filter((entry) => entry.trim().length > 0).map((entry) => {
      const colon = entry.indexOf(":");
      return colon < 1 ? cliError(`--departments expects <id>:<name>; got "${entry}"`) : { id: entry.slice(0, colon).trim(), name: entry.slice(colon + 1).trim() };
    }));
  }
  return byKind;
}

function initCommand(args: ParsedArgs): void {
  const kinds = requireString(args, "kinds", "wizard init requires --kinds <csv>").split(",").map((kind) => kind.trim()).filter((kind) => kind.length > 0);
  const out = requireString(args, "out", "wizard init requires --out <answers.json>");
  if (existsSync(out) && args.options.force !== true) cliError(`Answers file exists: ${out}. Use --force to replace it.`);
  const catalog = loadQuestionCatalog(optionalString(args, "catalog"));
  const created = createEmptyAnswersFile(catalog, kinds, {
    mode: choice(args, "mode", WIZARD_MODES, "normal"), level: choice(args, "level", LEVELS, "managed"), need: choice(args, "need", NEEDS, "normal"), serverRelease: INIT_SERVER_RELEASE,
  });
  const departments = parseDepartments(optionalString(args, "departments"));
  for (const kind of departments.keys()) if (!kinds.includes(kind)) cliError(`--departments names ${kind}, which is not in --kinds`);
  const file = { ...created, devices: { ...created.devices, kinds: created.devices.kinds.map((entry) => (departments.has(entry.kind) ? { ...entry, departments: departments.get(entry.kind)! } : entry)) } };
  const problems = validateAnswersFile(catalog, file);
  if (problems.length > 0) cliError(`Answers file would have ${String(problems.length)} problem(s): ${listed(problems)}`);
  writeJson(out, file);
  console.log(`Wrote ${resolve(out)}`);
}

function readAnswersFile(path: string): WizardAnswersFile {
  let parsed: Partial<WizardAnswersFile> | null;
  try { parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<WizardAnswersFile> | null; } catch (error) { return cliError(`Cannot read answers file ${path}: ${error instanceof Error ? error.message : String(error)}`); }
  if (typeof parsed !== "object" || parsed === null || parsed.schemaVersion !== 1 || typeof parsed.devices !== "object" || typeof parsed.answers !== "object") cliError(`Not an answers file: ${path}`);
  return parsed as WizardAnswersFile;
}

function listed(items: readonly string[]): string { return `${items.slice(0, 10).join("; ")}${items.length > 10 ? `; and ${String(items.length - 10)} more` : ""}`; }
function percent(value: number | null): string { return value === null ? "-" : `${String(Math.round(value * 100))}%`; }

function printScore(score: WizardScore, file: WizardAnswersFile, open: number, institutionOpen: number): void {
  const columns = [...file.devices.catalogues, "total"];
  const keys = Object.keys(score.overall);
  const deviceRows = keys.filter((key) => key.split("/")[0] !== INSTITUTION_KIND);
  const rows = [...deviceRows, ...(deviceRows.length > 0 ? ["total"] : []), ...keys.filter((key) => !deviceRows.includes(key))];
  const width = Math.max(26, ...rows.map((row) => row.length + 2));
  console.log(["device kind".padEnd(width), ...columns.map((column) => column.padStart(8)), "overall".padStart(9)].join(""));
  for (const kind of rows) {
    const overall = score.overall[kind];
    console.log([kind.padEnd(width), ...columns.map((column) => percent(score.cells[kind]?.[column]?.compliance ?? null).padStart(8)), (kind === "total" ? percent(score.run.value) + (score.run.capped ? "*" : "") : percent(overall?.value ?? null) + (overall?.capped === true ? "*" : "")).padStart(9)].join(""));
  }
  const { device, organization, whole } = score.grundschutz;
  console.log(`Grundschutz++: devices ${percent(device.compliance)}, organization ${percent(organization.compliance)}, whole catalogue ${percent(whole.compliance)}`);
  if (Object.keys(file.verified ?? {}).length > 0) {
    const met = score.verdicts.filter((entry) => entry.verdict === "met" || entry.verdict === "met-by-default");
    console.log(`Verified on a device: ${String(met.filter((entry) => entry.verified === "pass").length)} of ${String(met.length)} met items; ${String(score.verdicts.filter((entry) => entry.verified === "fail").length)} checks failed`);
  }
  console.log(`Answers by you ${String(score.answers.user)}, by default ${String(score.answers.default)}; open items ${String(open)}`);
  if (file.devices.kinds.some((entry) => entry.kind === INSTITUTION_KIND)) console.log(`Institution questionnaire: ${String(institutionOpen)} open`);
  const unmet = Object.entries(score.overall).flatMap(([kind, entry]) => entry.mandatoryUnmet.map((item) => `${kind} ${item}`));
  if (unmet.length > 0) console.log(`Mandatory items not met (* caps the number at ${percent(MANDATORY_UNMET_CAP)}): ${listed(unmet)}`);
  const gap = scoreGap(score);
  if (gap !== undefined) {
    // Only while it applies: what keeps the total below the answers that were given.
    const parts = [
      ...(gap.cannotBuild > 0 ? [`${String(gap.cannotBuild)} of ${String(gap.applicable)} items were answered "comply" but have no confirmed Relution setting yet, so nothing was built and they count 0 (listed in tasks.json)`] : []),
      ...(gap.metByDefault > 0 ? [`${String(gap.metByDefault)} count half: the system's default is the asked state, the policy does not set it`] : []),
      ...(gap.capped ? [`the overall number is capped at ${percent(MANDATORY_UNMET_CAP)} while a mandatory item is not met`] : []),
    ];
    console.log(`Why the score may be lower than you expect: ${parts.join("; ")}.`);
    if (gap.cannotBuild + gap.metByDefault > 0) console.log(`With those settings built and set, the same answers would reach ${percent(gap.reachable)} in total instead of ${percent(gap.compliance)}.`);
  }
  console.log(score.note);
}

function runCommand(args: ParsedArgs): void {
  const answersPath = requireString(args, "answers", "wizard requires --answers <file>");
  const scoreOnly = args.options["score-only"] === true;
  const draft = args.options.draft === true;
  const out = scoreOnly ? undefined : requireString(args, "out", "wizard requires --out <dir> unless --score-only");
  const key = scoreOnly ? undefined : requireNewArchiveKey(args);
  const catalog = loadQuestionCatalog(optionalString(args, "catalog"));
  const read = readAnswersFile(answersPath);
  const unknown = setAsideUnknownAnswers(catalog, read);
  const setAside = args.options["set-aside-unknown"] === true;
  const loaded = setAside ? unknown.file : read;
  if (setAside && unknown.moved.length > 0) console.error(`Set aside ${String(unknown.moved.length)} answer(s) the catalogue or the devices no longer know: ${listed(unknown.moved.map((entry) => `${entry.kind} ${entry.item}`))}`);
  const file = applyDefaults(catalog, { ...loaded, mode: choice(args, "mode", WIZARD_MODES as readonly WizardMode[], loaded.mode) });
  const problems = validateAnswersFile(catalog, file);
  if (problems.length > 0) cliError(`Answers file has ${String(problems.length)} problem(s): ${listed(problems)}${!setAside && unknown.moved.length > 0 ? `. ${String(unknown.moved.length)} of the answers are unknown to this catalogue or its devices; --set-aside-unknown keeps them in the file and builds without them` : ""}`);
  const { device: open, institution } = splitOpenItems(catalog, file);
  if (open.length > 0 && !draft && !scoreOnly) cliError(`${String(open.length)} open item(s): ${listed(open.map((entry) => `${entry.kind} ${entry.item}`))}. Answer them, or use --draft or --score-only.`);
  const bundle = loadBundle(args, file.devices.serverRelease);
  const appleSchema = loadAppleSchemaCatalog();
  // A score against other catalogue digests than the answers were given for is not comparable with an earlier one.
  if (catalogChanged(catalog, loaded)) console.error("Warning: the question catalogue changed since these answers were given; compare this score with earlier ones with care.");
  for (const notice of scopeNotices(catalog, file)) console.error(`Warning: ${notice}`);
  const result = buildFromAnswers(catalog, file, bundle, appleSchema, Date.now());
  if (result.conflicts.length > 0) cliError(`Conflicting field values: ${listed(result.conflicts.map((conflict) => `${conflict.kind} ${conflict.field}: ${conflict.items[0]} and ${conflict.items[1]} ask ${JSON.stringify(conflict.values[0])} and ${JSON.stringify(conflict.values[1])}`))}`);
  if (result.errors.length > 0) cliError(`Build failed: ${listed(result.errors)}`);
  const score = computeScore(file, computeVerdicts(catalog, file, result.policies, appleSchema, result.departments), catalog);
  if (out !== undefined && key !== undefined) writeWizardOutputs(out, key, catalog, { ...file, catalogDigests: catalog.digests }, result, score);
  if (args.options.json === true) printJson(score); else printScore(score, file, open.length, institution.length);
}

export function wizardCommand(args: ParsedArgs): void {
  const sub = args.positionals[0];
  if (sub === "check") checkCommand(args);
  else if (sub === "init") initCommand(args);
  else if (sub === undefined) runCommand(args);
  else cliError(`Unknown wizard subcommand: ${sub}`);
}
