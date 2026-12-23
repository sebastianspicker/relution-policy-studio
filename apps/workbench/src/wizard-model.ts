import {editorApiFetch} from 'rexp-studio/ui';
import {canonicalJson, INSTITUTION_KIND, scoreRowKey} from 'rexp-studio/browser';
import type {
  QuestionBundle,
  QuestionCatalog,
  QuestionRecord,
  QuestionUnit,
  UnitResponse,
  WizardAnswer,
  WizardAnswersFile,
  WizardDeviceKind,
  WizardScore,
  WizardVerifiedMark,
} from 'rexp-studio/browser';
import {request} from './api';
import type {EditorController, Project, Section} from './types';

export const wizardSteps = ['Devices', 'Questions', 'Build', 'Score'] as const;
export type WizardStep = (typeof wizardSteps)[number];

export function readStep(): WizardStep {
  const value = new URLSearchParams(location.search).get('step');
  return wizardSteps.find(step => step === value) ?? 'Devices';
}

export function writeStep(step: WizardStep) {
  const url = new URL(location.href);
  url.searchParams.set('step', step);
  history.pushState(null, '', url);
}

/** The catalogue is about 4 MB: fetch it once per page load and let every screen share it. */
let catalogPromise: Promise<QuestionCatalog> | undefined;
export function loadCatalog(): Promise<QuestionCatalog> {
  catalogPromise ??= request<{catalog: QuestionCatalog}>('/api/wizard/questions')
    .then(result => result.catalog)
    .catch(cause => {
      catalogPromise = undefined;
      throw cause;
    });
  return catalogPromise;
}

export interface WizardIndex {
  records: Map<string, QuestionRecord>;
  bundles: Map<string, QuestionBundle>;
  kinds: Map<string, WizardDeviceKind>;
  catalogues: Map<string, string>;
}

export function buildIndex(catalog: QuestionCatalog): WizardIndex {
  return {
    records: new Map(catalog.items.map(record => [record.item, record])),
    bundles: new Map(catalog.bundles.map(bundle => [bundle.id, bundle])),
    kinds: new Map(catalog.deviceKinds.map(kind => [kind.id, kind])),
    catalogues: new Map(catalog.catalogues.map(entry => [entry.id, entry.title])),
  };
}

/** What every wizard screen needs; `edit` changes the answers file through the project's autosave. */
export interface WizardContext {
  project: Project;
  catalog: QuestionCatalog;
  index: WizardIndex;
  file: WizardAnswersFile;
  units: QuestionUnit[];
  c?: EditorController;
  edit: (change: (file: WizardAnswersFile) => WizardAnswersFile) => void;
  /** Writes the answer of a unit; returns the engine's message when it refuses. */
  answer: (unit: QuestionUnit, response: UnitResponse) => string | undefined;
  /** Sets (or with undefined clears) one department's answer; returns the engine's message when it refuses. */
  answerDepartment: (
    kind: string,
    department: string,
    item: string,
    answer: Omit<WizardAnswer, 'by'> | undefined,
  ) => string | undefined;
  /** Records (or with undefined removes) the device-check mark of an item. */
  verify: (kind: string, item: string, mark: WizardVerifiedMark | undefined) => void;
  /** Runs a change the server makes to the saved project inside the save queue, so an edit meanwhile is no conflict. */
  exclusive: <T extends {project: Project}>(change: (saved: Project) => Promise<T>) => Promise<T>;
  flush: () => Promise<Project | undefined>;
  unitId: string | undefined;
  backToList: () => void;
  openUnit: (id: string | undefined, step?: WizardStep) => void;
  setStep: (step: WizardStep) => void;
  build: BuildState;
  setBuild: (change: Partial<BuildState>) => void;
  /** Reloads the page on the given section so the editor adopts the workspace the server has open now. */
  reloadWorkspace: (view: Section) => void;
}

export interface BuildResult {
  score: WizardScore | null;
  files: {kind: string; name: string}[];
  /** The answers the files were built from, as the server saved them. */
  answers: WizardAnswersFile;
  draft: boolean;
}

/** Lives in the wizard's frame, so that leaving the Build step loses neither a running build nor its error. */
export interface BuildState {
  busy: boolean;
  error: string;
  built?: BuildResult;
}

/** Whether the answers differ from those the files were built from. Later device checks do not change a file. */
export function isStale(built: BuildResult, file: WizardAnswersFile): boolean {
  const relevant = ({verified: _marks, setAside: _aside, ...rest}: WizardAnswersFile) => canonicalJson(rest);
  return built.answers !== file && relevant(built.answers) !== relevant(file);
}

export interface ScoreResponse {
  score: WizardScore | null;
  open: {kind: string; item: string}[];
  problems: string[];
  conflicts: {kind: string; field: string; items: [string, string]; values: [unknown, unknown]}[];
  errors: string[];
  notices: string[];
}

function archiveUrl(projectId: string, kind: string, department?: string) {
  const base = `/api/wizard/archive?projectId=${encodeURIComponent(projectId)}&kind=${encodeURIComponent(kind)}`;
  return department === undefined ? base : `${base}&department=${encodeURIComponent(department)}`;
}

async function problemOf(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => undefined);
  const reason = body?.error?.message ?? body?.error;
  return typeof reason === 'string' && reason ? reason : `${fallback} (${response.status})`;
}

async function fetchArchive(projectId: string, kind: string, department?: string): Promise<Blob> {
  const response = await editorApiFetch(archiveUrl(projectId, kind, department));
  if (!response.ok) throw new Error(await problemOf(response, 'Archive is not available'));
  return response.blob();
}

/** Any file of the last build, by the name the build response lists. */
export async function fetchFile(projectId: string, name: string): Promise<Blob> {
  const response = await editorApiFetch(
    `/api/wizard/file?projectId=${encodeURIComponent(projectId)}&name=${encodeURIComponent(name)}`,
  );
  if (!response.ok) throw new Error(await problemOf(response, `${name} is not available`));
  return response.blob();
}

async function savedProject(id: string): Promise<Project> {
  return (await request<{project: Project}>('/api/campusweave/project?id=' + encodeURIComponent(id))).project;
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * Puts the built archive of one device kind (or one of its departments) into a new policy workspace of the project and opens Policies.
 * The archive is fetched first, so a missing build changes nothing. The import uses the passphrase the server holds
 * for this session (the one the Build step set); the browser never sees it.
 */
export async function handOver(
  ctx: WizardContext,
  kind: string,
  department: string | undefined,
  status: (text: string) => void,
): Promise<void> {
  const {project, c, index} = ctx;
  const platform = index.kinds.get(kind)?.platform;
  if (!c || !platform) throw new Error('The policy editor is not ready. Try again in a moment.');
  if (c.isDirty) throw new Error('Save the policy draft in the editor before switching workspaces.');
  status('Fetching the built archive…');
  const archive = await fetchArchive(project.id, kind, department);
  const dataBase64 = await toBase64(archive);
  const previous = c.state.active_workspace_id ?? undefined;
  const name = `Wizard: ${rowLabel(ctx, scoreRowKey(kind, department))}`;
  status('Creating a policy workspace…');
  // The host changes the project also when the creation fails, so its state is adopted in both cases.
  const made = await ctx.exclusive(async saved => {
    const created = await request<{workspace: {id: string}; workspace_revision: string}>(
      '/api/campusweave/workspaces',
      {projectId: project.id, expectedRevision: saved.revision, name, platform},
    ).then(
      value => ({value}),
      (cause: unknown) => ({cause}),
    );
    return {created, project: await savedProject(project.id)};
  });
  if ('cause' in made.created) throw made.created.cause;
  const {workspace, workspace_revision: expectedRevision} = made.created.value;
  status('Importing the archive…');
  let problem = '';
  try {
    const response = await editorApiFetch('/api/import', {
      method: 'POST',
      // The page still holds the old workspace; this request is meant for the new one.
      headers: {'content-type': 'application/json', 'x-rexp-studio-workspace': workspace.id},
      body: JSON.stringify({fileName: `${name}.rexp`, dataBase64, expectedRevision}),
    });
    if (!response.ok) problem = await problemOf(response, 'Import failed');
  } catch (cause) {
    problem = cause instanceof Error ? cause.message : String(cause);
  }
  if (problem) {
    let restored = false;
    if (previous)
      restored = await request('/api/campusweave/workspaces/activate', {
        projectId: project.id,
        workspaceId: previous,
      }).then(
        () => true,
        () => false,
      );
    throw new Error(
      `The archive could not be imported: ${problem}. An empty policy workspace “${name}” was created and stays listed in Policies. ` +
        (restored
          ? 'Your previous workspace is open again.'
          : 'Reload the page to continue with the workspace that is open now.'),
    );
  }
  ctx.reloadWorkspace('Policies');
}

/** The heading of the open question; opening a question moves the focus here. */
export const QUESTION_HEADING_ID = 'wizard-question';

export const modeLabels = {quick: 'Quick', normal: 'Normal', detailed: 'Detailed'} as const;
export const useLabels = {
  'one-person': 'One person',
  'lending-pool': 'Lending pool',
  'shared-room': 'Shared in a room',
  display: 'Display',
} as const;
export const strengthLabels: Record<QuestionRecord['strength'], string> = {
  must: 'Must (MUSS)',
  should: 'Should (SOLLTE)',
  may: 'May (KANN)',
  'level-1': 'Level 1',
  'level-2': 'Level 2',
  vendor: 'Vendor guidance',
};
export const universalLabels: Record<string, string> = {na: 'Not applicable to this device', later: 'Later'};

export function kindLabel(ctx: Pick<WizardContext, 'index' | 'file'>, id: string): string {
  const choice = ctx.file.devices.kinds.find(entry => entry.kind === id);
  return choice?.name || ctx.index.kinds.get(id)?.label || id;
}

export function catalogueTitle(index: WizardIndex, id: string): string {
  return id === INSTITUTION_KIND ? 'Institution questionnaire (Grundschutz++)' : (index.catalogues.get(id) ?? id);
}

/** The list group of a unit: its catalogue, or the institution questionnaire as a group of its own. */
export function groupOf(unit: QuestionUnit): string {
  return unit.members.some(member => member.kind === INSTITUTION_KIND) ? INSTITUTION_KIND : unit.catalogue;
}

/** Label of a score row key: "<kind label>" or "<kind label> – <department name>". */
export function rowLabel(ctx: Pick<WizardContext, 'index' | 'file'>, key: string): string {
  const [kind = key, department] = key.split('/');
  if (department === undefined) return kindLabel(ctx, kind);
  const name = ctx.file.devices.kinds
    .find(entry => entry.kind === kind)
    ?.departments?.find(d => d.id === department)?.name;
  return `${kindLabel(ctx, kind)} – ${name ?? department}`;
}

/** The device kinds of a unit that have departments. */
export function departmentKinds(file: WizardAnswersFile, unit: QuestionUnit) {
  return unitKinds(unit).flatMap(kind => {
    const departments = file.devices.kinds.find(choice => choice.kind === kind)?.departments ?? [];
    return departments.length > 0 ? [{kind, departments}] : [];
  });
}

/** True when some department answers an item of the unit differently from its kind. */
export function hasDepartmentDifference(file: WizardAnswersFile, unit: QuestionUnit): boolean {
  return unit.members.some(member =>
    Object.values(file.departmentAnswers?.[member.kind] ?? {}).some(items => items[member.item] !== undefined),
  );
}

/** The distinct items a unit answers, in member order. */
export function unitRecords(index: WizardIndex, unit: QuestionUnit): QuestionRecord[] {
  const items = [...new Set(unit.members.map(member => member.item))];
  return items.flatMap(item => index.records.get(item) ?? []);
}

export function memberRecords(index: WizardIndex, unit: QuestionUnit): {kind: string; record: QuestionRecord}[] {
  return unit.members.flatMap(({kind, item}) => {
    const record = index.records.get(item);
    return record ? [{kind, record}] : [];
  });
}

export function unitKinds(unit: QuestionUnit): string[] {
  return [...new Set(unit.members.map(member => member.kind))];
}

/** Unit ids are bundle ids or item ids, so the question can be found from the id alone. */
export function questionOfId(index: WizardIndex, id: string): string {
  return index.bundles.get(id)?.question ?? index.records.get(id)?.question ?? id;
}

export function unitQuestion(index: WizardIndex, unit: QuestionUnit): string {
  return questionOfId(index, unit.id);
}

/** Group state over all linked records; a contradiction outweighs a difference. */
export function linkStateOf(records: QuestionRecord[]): 'agree' | 'differ' | 'contradict' {
  if (records.some(record => record.linkState === 'contradict')) return 'contradict';
  return records.some(record => record.linkState === 'differ') ? 'differ' : 'agree';
}

/** The stricter of the allowed values when the linked items order them; otherwise none is recommended. */
export function stricterValue(records: QuestionRecord[]): unknown {
  const parameter = records.find(record => record.parameter !== undefined)?.parameter;
  if (parameter === undefined) return undefined;
  const numbers = (parameter.allowedValues ?? []).filter((value): value is number => typeof value === 'number');
  const operators = records.flatMap(record =>
    (record.constraints ?? []).filter(entry => entry.path === parameter.path).map(entry => entry.operator),
  );
  if (numbers.length === 0 || operators.length === 0) return undefined;
  if (operators.every(operator => operator === 'atLeast')) return Math.max(...numbers);
  if (operators.every(operator => operator === 'atMost')) return Math.min(...numbers);
  return undefined;
}

export function distinctValues(records: QuestionRecord[]): unknown[] {
  const seen = new Map<string, unknown>();
  for (const record of records)
    for (const value of record.parameter?.allowedValues ?? []) seen.set(JSON.stringify(value), value);
  return [...seen.values()];
}

export function displayValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The answer id a unit recommends for the chosen protection level (the first catalogue's item where sources contradict). */
export function recommendedAnswer(ctx: Pick<WizardContext, 'index' | 'file'>, unit: QuestionUnit): string | undefined {
  const level = ctx.file.devices.protectionLevel;
  if (unit.type === 'bundle') return ctx.index.bundles.get(unit.id)?.recommended[level];
  return ctx.index.records.get(unit.id)?.recommended[level];
}

export function answerLabel(index: WizardIndex, unit: QuestionUnit, id: string): string {
  if (universalLabels[id]) return universalLabels[id];
  if (unit.type === 'bundle') return index.bundles.get(unit.id)?.answers.find(entry => entry.id === id)?.label ?? id;
  const record = index.records.get(unit.id);
  return record?.answers.find(entry => entry.id === id)?.label ?? id;
}

/** The answer that the unit's first member holds now. */
export function currentAnswer(file: WizardAnswersFile, unit: QuestionUnit) {
  const member = unit.members[0];
  return member === undefined ? undefined : file.answers[member.kind]?.[member.item];
}

/** An answer that records a miss: the user deviated or said it is not in place. */
export function isDeviating(file: WizardAnswersFile, unit: QuestionUnit): boolean {
  return unit.members.some(member => {
    const answer = file.answers[member.kind]?.[member.item]?.answer;
    return answer === 'deviate' || answer === 'not-in-place';
  });
}

export function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? 'n/a' : `${Math.round(value * 1000) / 10}%`;
}

export function points(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** The local date; the UTC date is still yesterday shortly after midnight. */
export function today(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
