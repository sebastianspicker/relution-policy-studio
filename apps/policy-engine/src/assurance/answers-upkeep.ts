/** Keeps an answers file usable when devices or the question catalogue change. No node: imports, the browser shares this file. */
import type { QuestionCatalog, WizardAnswer, WizardAnswersFile, WizardSetAsideAnswer, WizardVerifiedMark } from "./question-contracts.js";
import { canonicalJson } from "../platform/serialization/canonical-json-text.js";
import { chosenBenchmark, knownDepartments, newDeviceChoice, offersAnswer } from "./question-session.js";

/** Adds or removes a device kind. A removed kind keeps its name, versions and departments, and gets them back when it is chosen again. */
export function toggleDeviceKind(file: WizardAnswersFile, kind: string, on: boolean): WizardAnswersFile {
  const { removedKinds = [], ...devices } = file.devices;
  const chosen = devices.kinds.filter((choice) => choice.kind !== kind);
  const known = [...devices.kinds, ...removedKinds].find((choice) => choice.kind === kind) ?? newDeviceChoice(kind);
  const removed = removedKinds.filter((choice) => choice.kind !== kind);
  if (on) return { ...file, devices: { ...devices, kinds: [...chosen, known], ...(removed.length === 0 ? {} : { removedKinds: removed }) } };
  return { ...file, devices: { ...devices, kinds: chosen, removedKinds: [...removed, known] } };
}

/**
 * Moves every answer and check mark that the catalogue or the devices no longer know out of the run. They stay in the
 * file under `setAside`, so nothing is lost; without this step such a file is refused.
 */
export function setAsideUnknownAnswers(catalog: QuestionCatalog, file: WizardAnswersFile): { readonly file: WizardAnswersFile; readonly moved: readonly WizardSetAsideAnswer[] } {
  const records = new Map(catalog.items.map((record) => [record.item, record]));
  const kinds = new Set(catalog.deviceKinds.map((kind) => kind.id));
  const moved: WizardSetAsideAnswer[] = [];
  const known = (item: string, answer?: WizardAnswer): boolean => {
    const record = records.get(item);
    return record !== undefined && (answer === undefined || offersAnswer(record, answer.answer));
  };
  const answersOf = (kind: string, items: Readonly<Record<string, WizardAnswer>>, usable: boolean, department?: string): Record<string, WizardAnswer> => Object.fromEntries(Object.entries(items).filter(([item, answer]) => {
    if (usable && known(item, answer)) return true;
    moved.push({ kind, ...(department === undefined ? {} : { department }), item, answer });
    return false;
  }));
  const answers = mapFilled(file.answers, (kind, items) => answersOf(kind, items, kinds.has(kind)));
  const departmentAnswers = mapFilled(file.departmentAnswers ?? {}, (kind, byDepartment) => mapFilled(byDepartment, (department, items) =>
    answersOf(kind, items, kinds.has(kind) && knownDepartments(file, kind).some((entry) => entry.id === department), department)));
  const verified = mapFilled(file.verified ?? {}, (kind, items) => Object.fromEntries(Object.entries(items).filter(([item, mark]: [string, WizardVerifiedMark]) => {
    if (kinds.has(kind) && known(item)) return true;
    moved.push({ kind, item, verified: mark });
    return false;
  })));
  if (moved.length === 0) return { file, moved };
  const { departmentAnswers: _departments, verified: _verified, ...rest } = file;
  return {
    file: {
      ...rest, answers, setAside: [...(file.setAside ?? []), ...moved],
      ...(Object.keys(departmentAnswers).length === 0 ? {} : { departmentAnswers }),
      ...(Object.keys(verified).length === 0 ? {} : { verified }),
    },
    moved,
  };
}

/** Maps every group and leaves out the empty ones. */
function mapFilled<T, R extends object>(groups: Readonly<Record<string, T>>, map: (key: string, value: T) => R): Record<string, R> {
  return Object.fromEntries(Object.entries(groups).map(([key, value]) => [key, map(key, value)] as const).filter(([, value]) => Object.keys(value).length > 0));
}

/** Whether the answers were given against other catalogue data than the current one. */
export function catalogChanged(catalog: QuestionCatalog, file: WizardAnswersFile): boolean {
  return canonicalJson(catalog.digests) !== canonicalJson(file.catalogDigests);
}

/** What the score leaves out although it was chosen: a kind whose OS version matches none of its CIS benchmarks. */
export function scopeNotices(catalog: QuestionCatalog, file: WizardAnswersFile): string[] {
  if (!file.devices.catalogues.includes("cis")) return [];
  return file.devices.kinds.flatMap((choice) => {
    const kind = catalog.deviceKinds.find((entry) => entry.id === choice.kind);
    if (kind === undefined || kind.benchmarks.length === 0 || chosenBenchmark(kind, choice) !== undefined) return [];
    return [`${choice.name ?? kind.label}: no CIS benchmark matches the newest OS version "${choice.osVersion?.newest ?? ""}", so no CIS item is asked or scored. Benchmarks exist for ${kind.benchmarks.map((entry) => entry.osVersion).join(", ")}.`];
  });
}
