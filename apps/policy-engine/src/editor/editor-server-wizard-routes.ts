/** Policy wizard routes: the question catalogue, a live score, and builds into a private per-project directory. */
import { statSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { newArchiveKeyProblem } from "../archive/rexp-key-policy.js";
import { buildFromAnswers } from "../assurance/answers-build.js";
import { DEFAULT_QUESTION_CATALOG_FILE, loadQuestionCatalog } from "../assurance/question-catalog-loader.js";
import { DEPARTMENT_ID_PATTERN, type QuestionCatalog, type WizardAnswersFile, type WizardScore } from "../assurance/question-contracts.js";
import { catalogChanged, scopeNotices } from "../assurance/answers-upkeep.js";
import { applyDefaults, openItems, splitOpenItems, validateAnswersFile } from "../assurance/question-session.js";
import { computeScore } from "../assurance/score.js";
import { loadTemplateBundle, packagedTemplateBundlePath } from "../assurance/template-bundle.js";
import { computeVerdicts } from "../assurance/verdict.js";
import type { CampusWeaveProject } from "../contracts/campusweave.js";
import { CampusWeaveRevisionConflictError } from "../contracts/campusweave-errors.js";
import type { RelutionTemplateBundle } from "../contracts/template.js";
import { readBoundedRegularFileNoFollow } from "../platform/filesystem/bounded-file-read.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";
import type { CampusWeaveProjectStore } from "../workspace-state/campusweave-project-store.js";
import { requireNumber, requireString } from "./editor-api-request-input.js";
import { badRequest, HttpError } from "./editor-http-error.js";
import { readJsonBody } from "./editor-json-body.js";
import { sendJson } from "./editor-routes-utils.js";
import type { EditorRequestContext } from "./editor-server-contract.js";
import { wizardArchiveName, writeWizardOutputs } from "./wizard-outputs.js";

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;

let cachedCatalog: { readonly mtimeMs: number; readonly catalog: QuestionCatalog } | undefined;
const cachedBundles = new Map<string, RelutionTemplateBundle>();

export async function handleWizardApiRequest(
  url: URL, request: IncomingMessage, response: ServerResponse, context: EditorRequestContext,
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/wizard/questions") sendJson(response, 200, { catalog: requireCatalog() });
  else if (request.method === "GET" && url.pathname === "/api/wizard/score") sendScore(url, response, context);
  else if (request.method === "GET" && url.pathname === "/api/wizard/archive") sendArchive(url, response, context);
  else if (request.method === "GET" && url.pathname === "/api/wizard/file") sendFile(url, response, context);
  else if (request.method === "POST" && url.pathname === "/api/wizard/build") await build(request, response, context);
  else return false;
  return true;
}

function requireCatalog(): QuestionCatalog {
  try {
    const mtimeMs = statSync(DEFAULT_QUESTION_CATALOG_FILE).mtimeMs;
    if (cachedCatalog?.mtimeMs !== mtimeMs) cachedCatalog = { mtimeMs, catalog: loadQuestionCatalog() };
    return cachedCatalog.catalog;
  } catch (error) {
    throw new HttpError(503, errorMessage(error), true);
  }
}

function releaseBundle(release: string): RelutionTemplateBundle {
  const path = packagedTemplateBundlePath(release);
  let bundle = cachedBundles.get(path);
  if (bundle === undefined) { bundle = loadTemplateBundle(path); cachedBundles.set(path, bundle); }
  return bundle;
}

function requireStore(context: EditorRequestContext): CampusWeaveProjectStore {
  const runtime = context.runtimeState.campusweave;
  if (runtime === undefined) throw badRequest("CampusWeave host extension is not configured");
  return runtime.store;
}

function requireQuery(url: URL, key: string): string {
  const value = url.searchParams.get(key);
  if (value === null || value.length === 0) throw badRequest(`Expected query parameter: ${key}`);
  return value;
}

interface Evaluation {
  readonly file?: WizardAnswersFile;
  readonly open: { readonly kind: string; readonly item: string }[];
  readonly problems: string[];
  readonly conflicts: string[];
  readonly conflictRecords: ReturnType<typeof buildFromAnswers>["conflicts"];
  readonly errors: string[];
  /** What the reader of the score has to know: a changed catalogue, or a kind without a matching benchmark. */
  readonly notices: string[];
  readonly score: WizardScore | null;
  readonly result?: ReturnType<typeof buildFromAnswers>;
}

/** Defaults applied in memory, then validation, build and score. Nothing is saved. */
function evaluate(catalog: QuestionCatalog, project: CampusWeaveProject, context: EditorRequestContext): Evaluation {
  const none = { open: [], problems: [], conflicts: [], conflictRecords: [], errors: [], notices: [] as string[], score: null };
  const stored = project.wizard as Partial<WizardAnswersFile> | undefined;
  if (stored === undefined) return none;
  if (stored.schemaVersion !== 1 || typeof stored.devices !== "object" || stored.devices === null || typeof stored.answers !== "object" || stored.answers === null) {
    return { ...none, problems: ["The saved wizard data is not an answers file"] };
  }
  try {
    const file = applyDefaults(catalog, stored as WizardAnswersFile);
    const problems = validateAnswersFile(catalog, file);
    if (problems.length > 0) return { ...none, file, problems };
    const open = openItems(catalog, file);
    const notices = [...(catalogChanged(catalog, file) ? ["The question catalogue changed since these answers were given. Compare this score with earlier ones with care; the next build records the current catalogue."] : []), ...scopeNotices(catalog, file)];
    const result = buildFromAnswers(catalog, file, releaseBundle(file.devices.serverRelease), context.appleSchema, Date.now());
    const conflicts = result.conflicts.map((conflict) => `${conflict.kind} ${conflict.field}: ${conflict.items[0]} and ${conflict.items[1]} ask ${JSON.stringify(conflict.values[0])} and ${JSON.stringify(conflict.values[1])}`);
    if (conflicts.length > 0 || result.errors.length > 0) return { ...none, file, open, notices, conflicts, conflictRecords: result.conflicts, errors: result.errors };
    return { ...none, file, open, notices, result, score: computeScore(file, computeVerdicts(catalog, file, result.policies, context.appleSchema, result.departments), catalog) };
  } catch (error) {
    return { ...none, errors: [errorMessage(error)] };
  }
}

function sendScore(url: URL, response: ServerResponse, context: EditorRequestContext): void {
  const catalog = requireCatalog();
  const evaluation = evaluate(catalog, requireStore(context).get(requireQuery(url, "projectId")), context);
  sendJson(response, 200, { score: evaluation.score, open: evaluation.open, problems: evaluation.problems, conflicts: evaluation.conflictRecords, errors: evaluation.errors, notices: evaluation.notices });
}

async function build(request: IncomingMessage, response: ServerResponse, context: EditorRequestContext): Promise<void> {
  const body = await readJsonBody(request);
  const store = requireStore(context);
  const project = store.get(requireString(body, "projectId"));
  const expectedRevision = requireNumber(body, "expectedRevision");
  if (project.revision !== expectedRevision) {
    throw new CampusWeaveRevisionConflictError(`CampusWeave project revision conflict: expected ${String(expectedRevision)}, current ${String(project.revision)}`);
  }
  const catalog = requireCatalog();
  const evaluation = evaluate(catalog, project, context);
  if (project.wizard === undefined) throw badRequest("The project has no wizard answers");
  if (evaluation.problems.length > 0) throw badRequest(`Answers file has ${String(evaluation.problems.length)} problem(s): ${listed(evaluation.problems)}`);
  // Open items of the institution questionnaire do not block the device build; they count as unanswered.
  const deviceOpen = evaluation.file === undefined ? [] : splitOpenItems(catalog, evaluation.file).device;
  if (deviceOpen.length > 0 && body.draft !== true) throw new HttpError(409, `${String(deviceOpen.length)} open item(s); answer them or build a draft`);
  if (evaluation.conflicts.length > 0) throw new HttpError(409, `Conflicting field values: ${listed(evaluation.conflicts)}`);
  if (evaluation.errors.length > 0) throw new HttpError(409, `Build failed: ${listed(evaluation.errors)}`);
  const { result, score } = evaluation;
  // The build is made from the current catalogue, so the saved answers name it.
  const file = evaluation.file === undefined ? undefined : { ...evaluation.file, catalogDigests: catalog.digests };
  if (file === undefined || result === undefined || score === null) throw new HttpError(500, "The wizard build produced no result");
  const key = context.runtimeState.key;
  if (key === "") throw badRequest("Set the archive passphrase first");
  const keyProblem = newArchiveKeyProblem(key);
  if (keyProblem !== undefined) throw badRequest(keyProblem);
  const files = writeWizardOutputs(store.wizardPath(project.id), key, catalog, file, result, score);
  const saved = store.save({ ...project, wizard: file as unknown as JsonRecord }, expectedRevision);
  sendJson(response, 200, { project: saved, score, files, institutionOpen: evaluation.open.length - deviceOpen.length });
}

function sendArchive(url: URL, response: ServerResponse, context: EditorRequestContext): void {
  const store = requireStore(context);
  const projectId = requireQuery(url, "projectId");
  const kind = requireQuery(url, "kind");
  const deviceKind = requireCatalog().deviceKinds.find((entry) => entry.id === kind);
  if (deviceKind === undefined) throw badRequest(`Unknown device kind: ${kind}`);
  if (deviceKind.platform === "") throw new HttpError(404, `${kind} builds no archive`);
  // An archive of a device kind that was later removed from the run stays on disk; do not serve it as current.
  const chosen = (store.get(projectId).wizard as Partial<WizardAnswersFile> | undefined)?.devices?.kinds ?? [];
  const choice = chosen.find((entry) => entry.kind === kind);
  if (choice === undefined) throw new HttpError(404, `${kind} is not a device kind of this project's wizard run`);
  // The department id becomes part of a file name: it must match the id pattern and a department saved for this kind.
  const department = url.searchParams.get("department") ?? undefined;
  if (department !== undefined && (!DEPARTMENT_ID_PATTERN.test(department) || !(choice.departments ?? []).some((entry) => entry.id === department))) throw new HttpError(404, `${department} is not a department of ${kind} in this project's wizard run`);
  const fileName = wizardArchiveName(kind, department);
  let archive: Buffer;
  try {
    archive = readBoundedRegularFileNoFollow(join(store.wizardPath(projectId), fileName), { label: "Wizard archive", maxBytes: MAX_ARCHIVE_BYTES });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new HttpError(404, `No ${fileName} archive has been built for this project`);
  }
  response.writeHead(200, {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${fileName}"`,
    "content-length": String(archive.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(archive);
}

const OUTPUT_FILES = ["answers.json", "score.json", "tasks.json", "device-checks.json"];
const FILE_TYPES: Readonly<Record<string, string>> = { ".rexp": "application/octet-stream", ".json": "application/json; charset=utf-8", ".md": "text/markdown; charset=utf-8" };

/** Serves one file of the last build. Only names a build of this project's saved wizard can have written are served. */
function sendFile(url: URL, response: ServerResponse, context: EditorRequestContext): void {
  const store = requireStore(context);
  const projectId = requireQuery(url, "projectId");
  const requested = requireQuery(url, "name");
  const kinds = (store.get(projectId).wizard as Partial<WizardAnswersFile> | undefined)?.devices?.kinds ?? [];
  const allowed = [
    ...kinds.flatMap((choice) => [wizardArchiveName(choice.kind), ...(choice.departments ?? []).filter((entry) => DEPARTMENT_ID_PATTERN.test(entry.id)).map((entry) => wizardArchiveName(choice.kind, entry.id))]),
    ...OUTPUT_FILES,
    // Only a run with departments has an import sheet; one from an earlier run is not current.
    ...(kinds.some((choice) => (choice.departments ?? []).length > 0) ? ["import-sheet.md"] : []),
  ];
  // The path is built from the matched allowlist entry, never from the request value.
  const name = allowed.find((entry) => entry === requested);
  if (name === undefined || !/^[\w.-]+$/u.test(name)) throw new HttpError(404, `${requested} is not a file of this project's wizard build`);
  let content: Buffer;
  try {
    content = readBoundedRegularFileNoFollow(join(store.wizardPath(projectId), name), { label: "Wizard file", maxBytes: MAX_ARCHIVE_BYTES });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new HttpError(404, `${name} has not been built for this project`);
  }
  response.writeHead(200, {
    "content-type": FILE_TYPES[name.slice(name.lastIndexOf("."))] ?? "application/octet-stream",
    "content-disposition": `attachment; filename="${name}"`,
    "content-length": String(content.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(content);
}

function listed(items: readonly string[]): string { return `${items.slice(0, 10).join("; ")}${items.length > 10 ? `; and ${String(items.length - 10)} more` : ""}`; }
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
