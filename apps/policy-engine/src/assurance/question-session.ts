/** Pure question logic of the policy wizard (scope, units, defaults, answering, validation). No node: imports, the browser shares this file. */
import {
  ATTESTED_ELSEWHERE,
  DEPARTMENT_ID_PATTERN,
  INSTITUTION_KIND,
  UNIVERSAL_ANSWERS,
  WIZARD_CATALOGUES,
  WIZARD_MODES,
  type ProtectionLevel,
  type ProtectionNeed,
  type QuestionBundle,
  type QuestionCatalog,
  type QuestionRecord,
  type QuestionSet,
  type QuestionUnit,
  type WizardAnswer,
  type WizardAnswersFile,
  type WizardDepartment,
  type WizardDeviceChoice,
  type WizardDeviceKind,
  type WizardDevices,
  type WizardMode,
} from "./question-contracts.js";
import { withoutOutdatedMarks } from "./answers-marks.js";
import { withinLimit } from "./limit-values.js";

export interface QuestionPair { readonly kind: string; readonly record: QuestionRecord }
/** `answer` is an option id (item, group, bundle); `value` the chosen value of a group; `pick` the item a contradicting group follows, with every item that agrees with it. */
export interface UnitResponse { readonly answer?: string; readonly value?: unknown; readonly reason?: string; readonly pick?: string }

const LEVELS: readonly ProtectionLevel[] = ["essential", "managed", "high"];
const NEEDS: readonly ProtectionNeed[] = ["normal", "raised"];
const UNSAFE_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function pairKey(kind: string, item: string): string { return `${kind}\u0000${item}`; }
function modeIndex(mode: WizardMode): number { return WIZARD_MODES.indexOf(mode); }
function isRecordValue(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function sameValue(left: unknown, right: unknown): boolean { return JSON.stringify(left) === JSON.stringify(right); }

function pointerSegments(pointer: string): string[] {
  return pointer.split("/").slice(1).map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function pointerGet(value: unknown, pointer: string): unknown {
  return pointerSegments(pointer).reduce<unknown>((current, segment) => {
    if (Array.isArray(current)) return current[Number(segment)];
    return isRecordValue(current) && Object.hasOwn(current, segment) ? current[segment] : undefined;
  }, value);
}

export function pointerSet(root: Record<string, unknown>, pointer: string, value: unknown): void {
  const segments = pointerSegments(pointer);
  if (segments.length === 0 || segments.some((segment) => UNSAFE_SEGMENTS.has(segment))) throw new Error(`Unsafe value path: ${pointer}`);
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    const next = Object.hasOwn(current, segment) ? current[segment] : undefined;
    if (isRecordValue(next)) current = next;
    else { const created: Record<string, unknown> = {}; current[segment] = created; current = created; }
  }
  current[segments[segments.length - 1]!] = value;
}

function escapeSegment(segment: string): string { return segment.replace(/~/g, "~0").replace(/\//g, "~1"); }

/** Every leaf of a values object as a JSON pointer and its value. */
export function leaves(value: unknown, pointer = ""): [string, unknown][] {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.keys(value).length === 0) return [[pointer, value]];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, `${pointer}/${escapeSegment(key)}`));
}

function orderedConstraint(record: QuestionRecord, pointer: string): "atLeast" | "atMost" | "containsAll" | undefined {
  const operator = record.constraints?.find((entry) => entry.path === pointer)?.operator;
  return operator === "atLeast" || operator === "atMost" || operator === "containsAll" ? operator : undefined;
}

/** Whether a value meets one item's constraint for the field: its order for atLeast and atMost, equality otherwise. */
function meetsValue(record: QuestionRecord, pointer: string, asked: unknown, value: unknown): boolean {
  const operator = orderedConstraint(record, pointer);
  if ((operator === "atLeast" || operator === "atMost") && typeof value === "number" && typeof asked === "number") return withinLimit(operator, pointer, value, asked);
  return sameValue(value, asked);
}

interface FieldOwner { readonly value: unknown; readonly record: QuestionRecord }

/** The value that satisfies every item writing a field: the union where all ask for contained entries, otherwise the value of one item that also meets the others (8 where one asks at least 6 and another exactly 8). */
export function strictestValue(owners: readonly FieldOwner[], pointer: string): { readonly value: unknown } | undefined {
  if (owners.every((owner) => sameValue(owner.value, owners[0]!.value))) return { value: owners[0]!.value };
  if (owners.every((owner) => orderedConstraint(owner.record, pointer) === "containsAll" && Array.isArray(owner.value))) {
    return { value: owners.flatMap((owner) => owner.value as unknown[]).filter((entry, index, all) => all.findIndex((other) => sameValue(other, entry)) === index) };
  }
  return owners.find((candidate) => owners.every((owner) => meetsValue(owner.record, pointer, owner.value, candidate.value)));
}

function fieldKey(set: QuestionSet, pointer: string): string {
  const name = set.target === "WINDOWS_CUSTOM_CSP" && typeof set.values.name === "string" ? `:${set.values.name}` : "";
  return `${set.family}|${set.target}${name}|${pointer}`;
}

/** Two items are compatible when, on every platform both have comply sets for, each field they share has a value that meets both. */
function compatible(left: QuestionRecord, right: QuestionRecord, platforms: readonly string[]): boolean {
  return platforms.every((platform) => {
    const asked = new Map(answerSets(left, "comply", platform).flatMap((set) => leaves(set.values).map(([pointer, value]) => [fieldKey(set, pointer), value] as const)));
    return answerSets(right, "comply", platform).every((set) => leaves(set.values).every(([pointer, value]) => {
      const other = asked.get(fieldKey(set, pointer));
      return other === undefined || strictestValue([{ record: left, value: other }, { record: right, value }], pointer) !== undefined;
    }));
  });
}

/** The first number of a version text: "18.2", "iOS 18", "macOS 26 Tahoe". */
function versionNumber(version: string): number { return Number(/\d+(?:\.\d+)?/u.exec(version)?.[0] ?? 0); }

/** Newest benchmark whose osVersion is not above the fleet's newest version; without a version the newest. */
export function chosenBenchmark(kind: WizardDeviceKind, choice: WizardDeviceChoice): string | undefined {
  const newest = choice.osVersion?.newest;
  const limit = newest === undefined ? Infinity : versionNumber(newest);
  return kind.benchmarks.filter((entry) => versionNumber(entry.osVersion) <= limit).sort((a, b) => versionNumber(b.osVersion) - versionNumber(a.osVersion))[0]?.id;
}

/** Every (device kind, item) in scope: catalogues in the user's order, then catalogue order, then chosen kinds. */
export function applicablePairs(catalog: QuestionCatalog, devices: WizardDevices): QuestionPair[] {
  const kinds = new Map<string, string | undefined>();
  for (const choice of devices.kinds) {
    const kind = catalog.deviceKinds.find((entry) => entry.id === choice.kind);
    if (kind !== undefined) kinds.set(choice.kind, chosenBenchmark(kind, choice));
  }
  const raised = devices.protectionNeed === "raised";
  const pairs: QuestionPair[] = [];
  for (const catalogueId of devices.catalogues) {
    for (const record of catalog.items) {
      if (record.catalogue !== catalogueId || (!raised && (record.strength === "level-2" || record.strength === "may"))) continue;
      for (const [kind, benchmark] of kinds) {
        if (record.kinds.includes(kind) && (record.benchmark === undefined || record.benchmark === benchmark)) pairs.push({ kind, record });
      }
    }
  }
  return pairs;
}

function shortestMode(modes: readonly WizardMode[]): WizardMode {
  return modes.reduce((shortest, mode) => (modeIndex(mode) < modeIndex(shortest) ? mode : shortest));
}

interface Analysis { readonly units: QuestionUnit[]; readonly covered: Set<string>; readonly pairs: QuestionPair[] }

/** "Later" was chosen for the kind or for one of its departments. */
function isPostponed(file: WizardAnswersFile, member: { readonly kind: string; readonly item: string }): boolean {
  const own = file.departmentAnswers?.[member.kind];
  return file.answers[member.kind]?.[member.item]?.answer === "later"
    || (own !== undefined && (file.devices.kinds.find((choice) => choice.kind === member.kind)?.departments ?? []).some((department) => own[department.id]?.[member.item]?.answer === "later"));
}

function memberState(file: WizardAnswersFile, member: { readonly kind: string; readonly item: string }): "answered" | "open" | "default" {
  const answer = file.answers[member.kind]?.[member.item];
  if (answer === undefined || isPostponed(file, member)) return "open";
  return answer.by === "default" ? "default" : "answered";
}

function analyze(catalog: QuestionCatalog, file: WizardAnswersFile, mode: WizardMode): Analysis {
  const pairs = applicablePairs(catalog, file.devices);
  const level = file.devices.protectionLevel;
  const kindModes = new Map(file.devices.kinds.map((choice) => [choice.kind, choice.mode ?? mode]));
  const modeOf = (kind: string): WizardMode => kindModes.get(kind) ?? mode;
  const parent = pairs.map((_, index) => index);
  const find = (index: number): number => { while (parent[index] !== index) { parent[index] = parent[parent[index]!]!; index = parent[index]!; } return index; };
  const join = (a: number, b: number): void => { parent[find(a)] = find(b); };
  const byKey = new Map(pairs.map((pair, index) => [pairKey(pair.kind, pair.record.item), index]));
  const firstOfItem = new Map<string, number>();
  pairs.forEach((pair, index) => {
    const first = firstOfItem.get(pair.record.item);
    if (first === undefined) firstOfItem.set(pair.record.item, index); else join(first, index);
    for (const other of pair.record.sameAs) { const linked = byKey.get(pairKey(pair.kind, other)); if (linked !== undefined) join(index, linked); }
  });
  const components = new Map<number, number[]>();
  pairs.forEach((_, index) => components.set(find(index), [...(components.get(find(index)) ?? []), index]));

  const draft: { unit: QuestionUnit; memberPairs: QuestionPair[] }[] = [];
  const unasked: QuestionPair[] = [];
  for (const indexes of components.values()) {
    const memberPairs = indexes.map((index) => pairs[index]!);
    const askIn = shortestMode(memberPairs.map((pair) => pair.record.askIn));
    // The questionnaire of the institution is never forced into a short mode.
    const asked = modeIndex(askIn) <= Math.max(...memberPairs.map((pair) => modeIndex(modeOf(pair.kind))))
      || memberPairs.some((pair) => pair.kind !== INSTITUTION_KIND && pair.record.strength === "must" && pair.record.recommended[level] !== "comply");
    const first = memberPairs[0]!;
    const members = memberPairs.map((pair) => ({ kind: pair.kind, item: pair.record.item }));
    const states = members.map((member) => memberState(file, member));
    const state = !asked ? (members.some((member) => isPostponed(file, member)) ? "open" : "default") : states.every((entry) => entry === "answered") ? "answered" : "open";
    const type = new Set(members.map((member) => member.item)).size > 1 ? "group" : "item";
    draft.push({ unit: { id: first.record.item, type, catalogue: first.record.catalogue, section: first.record.section, askIn, members, asked, state }, memberPairs });
    if (!asked) unasked.push(...memberPairs);
  }

  const covered = new Set(draft.filter((entry) => entry.unit.asked).flatMap((entry) => entry.unit.members.map((member) => pairKey(member.kind, member.item))));
  const bundleCovered = new Set<string>();
  const loose = new Set(unasked.map((pair) => pairKey(pair.kind, pair.record.item)));
  for (const bundle of catalog.bundles) {
    const memberPairs = pairs.filter((pair) => modeIndex(bundle.askIn) <= modeIndex(modeOf(pair.kind)) && bundle.items.includes(pair.record.item) && loose.has(pairKey(pair.kind, pair.record.item)) && !bundleCovered.has(pairKey(pair.kind, pair.record.item)));
    if (memberPairs.length === 0) continue;
    const members = memberPairs.map((pair) => ({ kind: pair.kind, item: pair.record.item }));
    for (const member of members) { bundleCovered.add(pairKey(member.kind, member.item)); covered.add(pairKey(member.kind, member.item)); }
    const first = memberPairs[0]!;
    const state = members.every((member) => memberState(file, member) === "answered") ? "answered" : "open";
    draft.push({ unit: { id: bundle.id, type: "bundle", catalogue: first.record.catalogue, section: first.record.section, askIn: bundle.askIn, members, asked: true, state }, memberPairs });
  }
  // A unit whose members all moved into a bundle is shown once, as the bundle.
  const shown = draft.filter((entry) => entry.unit.asked || entry.unit.members.some((member) => !bundleCovered.has(pairKey(member.kind, member.item))));
  const kindOrder = file.devices.kinds.map((choice) => choice.kind);
  const rank = (entry: { unit: QuestionUnit }): [number, number, number, string] => [
    file.devices.catalogues.indexOf(entry.unit.catalogue),
    new Set(entry.unit.members.map((member) => member.kind)).size > 1 ? 0 : 1,
    Math.min(...entry.unit.members.map((member) => kindOrder.indexOf(member.kind))),
    entry.unit.section,
  ];
  const ordered = shown.map((entry, index) => ({ entry, index })).sort((a, b) => {
    const left = rank(a.entry); const right = rank(b.entry);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2] || (left[3] < right[3] ? -1 : left[3] > right[3] ? 1 : 0) || a.index - b.index;
  });
  return { units: ordered.map((entry) => entry.entry.unit), covered, pairs };
}

/** The screens of a mode (asked units and bundles first-class; unasked units carry `asked: false` and take their recommended answers). */
export function questionUnits(catalog: QuestionCatalog, file: WizardAnswersFile, mode: WizardMode = file.mode): QuestionUnit[] {
  return analyze(catalog, file, mode).units;
}

/** Members of asked units with no user answer yet (no answer, or a default from a shorter mode), and everything put off to "later", also by a department or on an item this mode does not ask. */
export function openItems(catalog: QuestionCatalog, file: WizardAnswersFile): { readonly kind: string; readonly item: string }[] {
  const open = questionUnits(catalog, file).flatMap((unit) => unit.members.filter((member) => (unit.asked ? memberState(file, member) !== "answered" : isPostponed(file, member))));
  // A unit that is only partly in a bundle shares members with it.
  return [...new Map(open.map((member) => [pairKey(member.kind, member.item), member])).values()];
}

/** Open items split by what they block: device items stop a build, institution items are only reported. */
export function splitOpenItems(catalog: QuestionCatalog, file: WizardAnswersFile): { readonly device: { readonly kind: string; readonly item: string }[]; readonly institution: { readonly kind: string; readonly item: string }[] } {
  const open = openItems(catalog, file);
  const noPlatform = new Set(catalog.deviceKinds.filter((kind) => kind.platform === "").map((kind) => kind.id));
  return { device: open.filter((entry) => !noPlatform.has(entry.kind)), institution: open.filter((entry) => noPlatform.has(entry.kind)) };
}

type Entry = { readonly kind: string; readonly item: string; readonly answer: WizardAnswer };

function withAnswers(file: WizardAnswersFile, entries: readonly Entry[]): WizardAnswersFile {
  const answers: Record<string, Record<string, WizardAnswer>> = Object.fromEntries(Object.entries(file.answers).map(([kind, items]) => [kind, { ...items }]));
  for (const entry of entries) (answers[entry.kind] ??= {})[entry.item] = entry.answer;
  return { ...file, answers };
}

function optionOf(record: QuestionRecord, answer: string): { readonly needsReason?: boolean } | undefined {
  return record.answers.find((option) => option.id === answer) ?? ((UNIVERSAL_ANSWERS as readonly string[]).includes(answer) ? {} : answer === ATTESTED_ELSEWHERE ? { needsReason: true } : undefined);
}

/** Whether an item offers an answer id, its own or a universal one. */
export function offersAnswer(record: QuestionRecord, answer: string): boolean { return optionOf(record, answer) !== undefined; }

/** Gives every applicable item that no asked unit covers its recommended answer. The user's own answers stay; earlier defaults are derived again, so a changed level or mode leaves none behind. Those of a kind or catalogue that is not chosen now stay with their device checks until it is chosen again. */
export function applyDefaults(catalog: QuestionCatalog, file: WizardAnswersFile): WizardAnswersFile {
  const { covered, pairs } = analyze(catalog, file, file.mode);
  const level = file.devices.protectionLevel;
  const chosen = new Set(pairs.map(({ kind, record }) => pairKey(kind, record.item)));
  const own: Record<string, Record<string, WizardAnswer>> = Object.fromEntries(Object.entries(file.answers).map(([kind, items]) =>
    [kind, Object.fromEntries(Object.entries(items).filter(([item, answer]) => answer.by !== "default" || !chosen.has(pairKey(kind, item))))]));
  const entries: Entry[] = [];
  for (const { kind, record } of pairs) {
    if (covered.has(pairKey(kind, record.item)) || own[kind]?.[record.item] !== undefined) continue;
    const answer = record.recommended[level];
    const reason = answer === "deviate" || optionOf(record, answer)?.needsReason === true ? { reason: `Default for protection level ${level}` } : {};
    entries.push({ kind, item: record.item, answer: { answer, by: "default", mode: file.devices.kinds.find((choice) => choice.kind === kind)?.mode ?? file.mode, ...reason } });
  }
  return withoutOutdatedMarks(file, withAnswers({ ...file, answers: own }, entries));
}

/** The sets an answer writes on a platform; a chosen value replaces the parameter path of the first set. */
export function answerSets(record: QuestionRecord, answerId: string, platform: string, value?: unknown): QuestionSet[] {
  const all = record.answers.find((option) => option.id === answerId)?.sets ?? [];
  const sets = all.filter((set) => set.platform === undefined || set.platform === platform);
  const path = record.parameter?.path;
  if (value === undefined || path === undefined) return [...sets];
  // The value goes into the set that carries the parameter's field; a control's sets for other platforms or other fields stay as asked.
  const carries = (set: QuestionSet): boolean => pointerGet(set.values, path) !== undefined;
  const target = sets.find(carries) ?? (all.some(carries) ? undefined : sets[0]);
  return sets.map((set) => {
    if (set !== target) return set;
    const values = structuredClone(set.values) as Record<string, unknown>;
    pointerSet(values, path, value);
    return { ...set, values };
  });
}

function askedValue(record: QuestionRecord): unknown {
  const path = record.parameter?.path;
  if (path === undefined) return undefined;
  const fromSet = record.answers.find((option) => option.id === "comply")?.sets?.[0];
  return (fromSet === undefined ? undefined : pointerGet(fromSet.values, path)) ?? record.constraints?.find((entry) => entry.path === path)?.value ?? record.parameter?.defaultValue;
}

/** True when a chosen value is what the item asks, or stricter through its ordered constraint. */
function valueSatisfies(record: QuestionRecord, value: unknown): boolean {
  const path = record.parameter?.path;
  if (path === undefined) return false;
  const asked = askedValue(record);
  const ordered = record.constraints?.find((entry) => entry.path === path && (entry.operator === "atLeast" || entry.operator === "atMost"));
  if (ordered === undefined || typeof value !== "number" || typeof asked !== "number") return sameValue(asked, value);
  return withinLimit(ordered.operator === "atLeast" ? "atLeast" : "atMost", path, value, asked);
}

/** The items of `items` that comply when `pick` is chosen: the item itself and every item compatible with it. */
function agreeing(catalog: QuestionCatalog, unit: QuestionUnit, items: readonly string[], pick: string): string[] {
  const records = new Map(catalog.items.map((record) => [record.item, record]));
  const picked = records.get(pick);
  if (picked === undefined || !items.includes(pick)) throw new Error(`${pick} is not an item of ${unit.id}`);
  const platforms = [...new Set(unit.members.map((member) => catalog.deviceKinds.find((kind) => kind.id === member.kind)?.platform ?? ""))];
  return items.filter((item) => item === pick || compatible(picked, records.get(item)!, platforms));
}

/** The choices of a contradicting group: one per distinct set of agreeing items, in the catalogue order of the run; `agrees` complies when `pick` is chosen. */
export function pickChoices(catalog: QuestionCatalog, file: WizardAnswersFile, unit: QuestionUnit): { pick: string; agrees: string[] }[] {
  const order = new Map(catalog.items.map((record) => [record.item, file.devices.catalogues.indexOf(record.catalogue)]));
  const items = [...new Set(unit.members.map((member) => member.item))].sort((a, b) => order.get(a)! - order.get(b)!);
  const seen = new Set<string>();
  const choices: { pick: string; agrees: string[] }[] = [];
  for (const pick of items) {
    const agrees = agreeing(catalog, unit, items, pick);
    if (!seen.has(agrees.join("\u0000"))) { seen.add(agrees.join("\u0000")); choices.push({ pick, agrees }); }
  }
  return choices;
}

/** Writes one answer per member of a unit, or only for `targets` among them. Throws when a member does not offer the answer. */
export function answerUnit(catalog: QuestionCatalog, file: WizardAnswersFile, unit: QuestionUnit, response: UnitResponse, targets: QuestionUnit["members"] = unit.members): WizardAnswersFile {
  const records = new Map(catalog.items.map((record) => [record.item, record]));
  const bundle: QuestionBundle | undefined = unit.type === "bundle" ? catalog.bundles.find((entry) => entry.id === unit.id) : undefined;
  if (unit.type === "bundle" && bundle === undefined) throw new Error(`Unknown bundle: ${unit.id}`);
  const option = bundle?.answers.find((entry) => entry.id === response.answer);
  if (bundle !== undefined && option === undefined) throw new Error(`Bundle ${bundle.id} does not offer answer ${String(response.answer)}`);
  const reasonText = response.reason?.trim();
  // A group can span platforms whose fields count in different units (minutes, milliseconds), so a value goes only to the field it was offered for.
  const valuePaths = new Set(unit.type === "group" && response.value !== undefined ? unit.members.flatMap((member) => {
    const parameter = records.get(member.item)?.parameter;
    return parameter?.allowedValues?.some((allowed) => sameValue(allowed, response.value)) === true ? [parameter.path] : [];
  }) : []);
  // The fields the shared value is written to; an item without a parameter of its own is compared on them.
  const sharedPaths = valuePaths.size > 0 ? valuePaths : new Set(unit.members.flatMap((member) => records.get(member.item)?.parameter?.path ?? []));
  const satisfied = (record: QuestionRecord): boolean => (record.parameter !== undefined ? valueSatisfies(record, response.value)
    : (record.answers.find((entry) => entry.id === "comply")?.sets ?? []).flatMap((set) => leaves(set.values)).every(([pointer, asked]) => !sharedPaths.has(pointer) || meetsValue(record, pointer, asked, response.value)));
  const agrees = response.pick === undefined ? undefined : agreeing(catalog, unit, [...new Set(unit.members.map((member) => member.item))], response.pick);
  const entries = targets.map((member): Entry => {
    const record = records.get(member.item);
    if (record === undefined) throw new Error(`Unknown item: ${member.item}`);
    let given: Omit<WizardAnswer, "by">;
    const via = bundle !== undefined ? bundle.id : member.item === unit.id ? undefined : unit.id;
    if (option !== undefined) given = { answer: option.applyPer?.[member.item] ?? option.apply };
    else if (response.pick !== undefined) {
      given = agrees!.includes(member.item) ? { answer: "comply" } : { answer: "deviate", reason: `Contradicts ${response.pick}, whose value was chosen` };
    } else if (response.value !== undefined && unit.type === "group" && valuePaths.size > 0 && record.parameter !== undefined && !valuePaths.has(record.parameter.path)) {
      given = { answer: "comply" };
    } else if (response.value !== undefined && unit.type === "group") {
      const value = record.parameter === undefined ? {} : { value: response.value };
      given = satisfied(record)
        ? { answer: "comply", ...value }
        : { answer: "deviate", ...value, reason: `Asks ${JSON.stringify(askedValue(record))}; ${JSON.stringify(response.value)} was chosen` };
    } else {
      if (response.answer === undefined) throw new Error(`No answer given for ${unit.id}`);
      given = { answer: response.answer, ...(response.value === undefined ? {} : { value: response.value }) };
    }
    if (optionOf(record, given.answer) === undefined) throw new Error(`${member.item} does not offer answer ${given.answer}`);
    // One reason explains the whole unit; items that comply with a bundle need none.
    const wanted = bundle === undefined || given.answer === "na" || optionOf(record, given.answer)?.needsReason === true;
    const reason = given.reason ?? (!wanted || reasonText === undefined || reasonText.length === 0 ? undefined : reasonText);
    return { kind: member.kind, item: member.item, answer: { ...given, ...(reason === undefined ? {} : { reason }), by: "user", ...(via === undefined ? {} : { via }) } };
  });
  return withoutOutdatedMarks(file, withAnswers(file, entries));
}

function parameterProblem(record: QuestionRecord, value: unknown): string | undefined {
  const parameter = record.parameter;
  if (parameter === undefined) return undefined;
  const wrongType = parameter.valueType === "enum" ? false : parameter.valueType === "integer" ? !Number.isInteger(value) : typeof value !== parameter.valueType;
  if (wrongType) return `value is not a ${parameter.valueType}`;
  if (typeof value === "number" && ((parameter.minimum !== undefined && value < parameter.minimum) || (parameter.maximum !== undefined && value > parameter.maximum))) return "value is out of range";
  if (parameter.allowedValues !== undefined && !parameter.allowedValues.some((allowed) => sameValue(allowed, value))) return "value is not allowed";
  return undefined;
}

function isCalendarDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function answerProblems(records: ReadonlyMap<string, QuestionRecord>, label: string, item: string, answer: WizardAnswer): string[] {
  const record = records.get(item);
  if (record === undefined) return [`${label}: unknown item ${item}`];
  const option = optionOf(record, answer.answer);
  if (option === undefined) return [`${label} ${item}: unknown answer ${answer.answer}`];
  const problems: string[] = [];
  if ((option.needsReason === true || answer.answer === "na") && (answer.reason ?? "").trim().length === 0) problems.push(`${label} ${item}: answer ${answer.answer} needs a reason`);
  const valueProblem = answer.value === undefined ? undefined : parameterProblem(record, answer.value);
  if (valueProblem !== undefined) problems.push(`${label} ${item}: ${valueProblem}`);
  return problems;
}

/** The departments of a kind, also while the kind is not chosen: its answers wait for it. */
export function knownDepartments(file: WizardAnswersFile, kind: string): readonly WizardDepartment[] {
  return [...file.devices.kinds, ...(file.devices.removedKinds ?? [])].find((choice) => choice.kind === kind)?.departments ?? [];
}

/** Unknown kind, item or answer id; reasons and values that a record requires. */
export function validateAnswersFile(catalog: QuestionCatalog, file: WizardAnswersFile): string[] {
  const problems: string[] = [];
  if (file.schemaVersion !== 1) problems.push(`Unsupported answers file schemaVersion: ${String(file.schemaVersion)}`);
  if (!WIZARD_MODES.includes(file.mode)) problems.push(`Unknown mode: ${String(file.mode)}`);
  if (!LEVELS.includes(file.devices.protectionLevel)) problems.push(`Unknown protection level: ${String(file.devices.protectionLevel)}`);
  if (!NEEDS.includes(file.devices.protectionNeed)) problems.push(`Unknown protection need: ${String(file.devices.protectionNeed)}`);
  for (const id of file.devices.catalogues) if (!WIZARD_CATALOGUES.includes(id) || !catalog.catalogues.some((entry) => entry.id === id)) problems.push(`Unknown catalogue: ${String(id)}`);
  if (new Set(file.devices.catalogues).size !== file.devices.catalogues.length) problems.push("A catalogue is listed twice");
  for (const choice of file.devices.kinds) {
    if (!catalog.deviceKinds.some((kind) => kind.id === choice.kind)) problems.push(`Unknown device kind: ${choice.kind}`);
    if (choice.mode !== undefined && !WIZARD_MODES.includes(choice.mode)) problems.push(`Unknown mode for ${choice.kind}: ${String(choice.mode)}`);
  }
  const records = new Map(catalog.items.map((record) => [record.item, record]));
  for (const [kind, items] of Object.entries(file.answers)) {
    if (!catalog.deviceKinds.some((entry) => entry.id === kind)) { problems.push(`Unknown device kind in answers: ${kind}`); continue; }
    for (const [item, answer] of Object.entries(items)) problems.push(...answerProblems(records, kind, item, answer));
  }
  for (const choice of file.devices.kinds) {
    const departments = choice.departments ?? [];
    if (departments.length > 0 && catalog.deviceKinds.find((entry) => entry.id === choice.kind)?.platform === "") problems.push(`${choice.kind} builds no policy and cannot have departments`);
    for (const department of departments) {
      if (!DEPARTMENT_ID_PATTERN.test(department.id)) problems.push(`${choice.kind}: department id ${String(department.id)} is not a lower-case id of up to 32 characters`);
      if (typeof department.name !== "string" || department.name.trim().length === 0) problems.push(`${choice.kind}/${department.id}: department needs a name`);
    }
    if (new Set(departments.map((department) => department.id)).size !== departments.length) problems.push(`${choice.kind}: department ids are not unique`);
  }
  for (const [kind, byDepartment] of Object.entries(file.departmentAnswers ?? {})) {
    const known = knownDepartments(file, kind);
    for (const [department, items] of Object.entries(byDepartment)) {
      if (!known.some((entry) => entry.id === department)) { problems.push(`Unknown department in answers: ${kind}/${department}`); continue; }
      for (const [item, answer] of Object.entries(items)) problems.push(...answerProblems(records, `${kind}/${department}`, item, answer));
    }
  }
  for (const [kind, items] of Object.entries(file.verified ?? {})) {
    if (!catalog.deviceKinds.some((entry) => entry.id === kind)) { problems.push(`Unknown device kind in verified: ${kind}`); continue; }
    for (const [item, mark] of Object.entries(items)) {
      if (!records.has(item)) problems.push(`${kind}: verified mark for unknown item ${item}`);
      if (mark.result !== "pass" && mark.result !== "fail") problems.push(`${kind} ${item}: verified result must be pass or fail`);
      if (!isCalendarDate(mark.at)) problems.push(`${kind} ${item}: verified date must be YYYY-MM-DD`);
    }
  }
  return problems;
}

/** The answer of one department: its own where it differs from the kind's, else the kind's. */
export function effectiveAnswer(file: WizardAnswersFile, kind: string, department: string | undefined, item: string): WizardAnswer | undefined {
  return (department === undefined ? undefined : file.departmentAnswers?.[kind]?.[department]?.[item]) ?? file.answers[kind]?.[item];
}

/** Sets one department's answer for one item. `undefined`, or an answer equal to the kind's, clears it so the item follows the kind. */
export function answerForDepartment(catalog: QuestionCatalog, file: WizardAnswersFile, kind: string, department: string, item: string, answer: Omit<WizardAnswer, "by"> | undefined): WizardAnswersFile {
  if (!file.devices.kinds.find((choice) => choice.kind === kind)?.departments?.some((entry) => entry.id === department)) throw new Error(`Unknown department: ${kind}/${department}`);
  const record = catalog.items.find((entry) => entry.item === item);
  if (record === undefined) throw new Error(`Unknown item: ${item}`);
  if (answer !== undefined && optionOf(record, answer.answer) === undefined) throw new Error(`${item} does not offer answer ${answer.answer}`);
  const own = file.answers[kind]?.[item];
  const same = answer !== undefined && own !== undefined && sameValue([answer.answer, answer.value, answer.reason?.trim()], [own.answer, own.value, own.reason?.trim()]);
  const all = Object.fromEntries(Object.entries(file.departmentAnswers ?? {}).map(([name, byDepartment]) => [name, Object.fromEntries(Object.entries(byDepartment).map(([id, items]) => [id, { ...items }]))]));
  const items = ((all[kind] ??= {})[department] ??= {});
  if (answer === undefined || same) delete items[item]; else items[item] = { ...answer, by: "user" };
  if (Object.keys(items).length === 0) delete all[kind]![department];
  if (Object.keys(all[kind]!).length === 0) delete all[kind];
  const { departmentAnswers: _previous, ...rest } = file;
  return withoutOutdatedMarks(file, Object.keys(all).length === 0 ? rest : { ...rest, departmentAnswers: all });
}

/** A newly chosen device kind. The institution questionnaire is asked in detail unless it is given another mode. */
export function newDeviceChoice(kind: string): WizardDeviceChoice { return kind === INSTITUTION_KIND ? { kind, mode: "detailed" } : { kind }; }

/** An answers file without answers, for the given device kinds. */
export function createEmptyAnswersFile(
  catalog: QuestionCatalog,
  kinds: readonly string[],
  options: { readonly mode: WizardMode; readonly level: ProtectionLevel; readonly need: ProtectionNeed; readonly serverRelease: string },
): WizardAnswersFile {
  const unknown = kinds.filter((id) => !catalog.deviceKinds.some((kind) => kind.id === id));
  if (unknown.length > 0) throw new Error(`Unknown device kind: ${unknown.join(", ")}. Available: ${catalog.deviceKinds.map((kind) => kind.id).join(", ")}`);
  return {
    schemaVersion: 1,
    devices: {
      kinds: [...new Set(kinds)].map(newDeviceChoice),
      serverRelease: options.serverRelease,
      protectionNeed: options.need,
      protectionLevel: options.level,
      catalogues: WIZARD_CATALOGUES.filter((id) => catalog.catalogues.some((entry) => entry.id === id)),
    },
    mode: options.mode,
    catalogDigests: catalog.digests,
    answers: {},
  };
}
