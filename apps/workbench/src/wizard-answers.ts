import {ATTESTED_ELSEWHERE, answerUnit, pickChoices} from 'rexp-studio/browser';
import type {
  QuestionParameter,
  QuestionRecord,
  QuestionSet,
  QuestionUnit,
  UnitResponse,
  WizardAnswer,
  WizardAnswersFile,
} from 'rexp-studio/browser';
import {
  catalogueTitle,
  displayValue,
  distinctValues,
  linkStateOf,
  recommendedAnswer,
  stricterValue,
  universalLabels,
  unitRecords,
  type WizardContext,
} from './wizard-model';
import {parseParameter} from './wizard-parameter';

/** What the answer rules need; every screen passes its whole context. */
export type AnswerScope = Pick<WizardContext, 'catalog' | 'index' | 'file'>;

export interface Choice {
  key: string;
  label: string;
  effect?: string;
  needsReason: boolean;
  recommended: boolean;
  sets?: readonly QuestionSet[];
}

export function choicesOf(scope: AnswerScope, unit: QuestionUnit): Choice[] {
  const {file, index} = scope;
  const records = unitRecords(index, unit);
  const level = file.devices.protectionLevel;
  const bundle = unit.type === 'bundle' ? index.bundles.get(unit.id) : undefined;
  if (bundle)
    return bundle.answers.map(answer => ({
      key: answer.id,
      label: answer.label,
      effect: answer.effect,
      needsReason: bundleNeedsReason(scope, unit, answer.id),
      recommended: bundle.recommended[level] === answer.id,
    }));
  const first = records[0];
  if (!first) return [];
  const universal = Object.entries(universalLabels).map(([key, label]) => ({
    key,
    label,
    needsReason: key === 'na',
    recommended: false,
  }));
  const state = unit.type === 'group' ? linkStateOf(records) : 'agree';
  const deviate = first.answers.find(option => option.id === 'deviate');
  const own: Choice[] = [];
  if (state === 'differ') {
    const stricter = stricterValue(records);
    for (const value of distinctValues(records))
      own.push({
        key: 'value:' + JSON.stringify(value),
        label: `Use ${displayValue(value)}`,
        effect: valueEffect(scope, unit, value),
        needsReason: false,
        recommended: stricter !== undefined && JSON.stringify(stricter) === JSON.stringify(value),
      });
  } else if (state === 'contradict') {
    pickChoices(scope.catalog, file, unit).forEach(({pick, agrees}, position) => {
      const record = index.records.get(pick);
      if (!record) return;
      own.push({
        key: 'pick:' + pick,
        label: `Follow ${sourceName(scope, record)}: ${record.asks}`,
        effect:
          `Sources that comply: ${agrees
            .flatMap(item => index.records.get(item) ?? [])
            .map(source => sourceName(scope, source))
            .join(', ')}. ` + 'Sources that ask something else are recorded as deviations.',
        needsReason: false,
        recommended: position === 0,
      });
    });
  } else {
    for (const option of first.answers)
      if (records.every(record => record.answers.some(other => other.id === option.id)))
        own.push({
          key: option.id,
          label: option.label,
          effect:
            option.effect ??
            (option.id === 'comply' ? first.effect.comply : option.id === 'deviate' ? first.effect.deviate : undefined),
          needsReason: option.needsReason === true,
          recommended: first.recommended[level] === option.id,
          sets: option.sets,
        });
  }
  if (state !== 'agree' && deviate)
    own.push({
      key: 'deviate',
      label: deviate.label,
      effect: first.effect.deviate,
      needsReason: true,
      recommended: false,
    });
  // Settings and parameters only; an attestation already offers its own "in place" answer.
  const attestable =
    records.every(record => record.kind !== 'attestation') && !own.some(c => c.key === ATTESTED_ELSEWHERE);
  if (attestable)
    own.push({
      key: ATTESTED_ELSEWHERE,
      label: 'Already in place by other means',
      effect: 'The operating system or another function does this on these devices',
      needsReason: true,
      recommended: false,
    });
  return [...own, ...universal];
}

function sourceName({index}: AnswerScope, record: QuestionRecord): string {
  return `${catalogueTitle(index, record.catalogue)} ${record.ref}`;
}

/** A bundle answer may make one of its items deviate, and that item then needs a reason. */
function bundleNeedsReason({index}: AnswerScope, unit: QuestionUnit, answerId: string): boolean {
  const answer = index.bundles.get(unit.id)?.answers.find(entry => entry.id === answerId);
  return unit.members.some(member => {
    const id = answer?.applyPer?.[member.item] ?? answer?.apply;
    return index.records.get(member.item)?.answers.find(option => option.id === id)?.needsReason === true;
  });
}

/** Names the sources a value does not satisfy: they are recorded as deviations. */
function valueEffect(scope: AnswerScope, unit: QuestionUnit, value: unknown): string {
  const answers = answerUnit(scope.catalog, scope.file, unit, {value}).answers;
  const missed = unitRecords(scope.index, unit).filter(record =>
    unit.members.some(
      member => member.item === record.item && answers[member.kind]?.[member.item]?.answer === 'deviate',
    ),
  );
  return missed.length === 0
    ? 'Satisfies every linked source.'
    : `Recorded as a deviation from ${missed.map(record => sourceName(scope, record)).join(', ')}.`;
}

/** The response of a choice. A reason goes along only when the choice asks for one. */
/** What an answer that is being given still needs: `asked` is the value to enter, if this choice takes one. */
export function checkAnswer(
  chosen: Choice | undefined,
  parameter: QuestionParameter | undefined,
  reason: string,
  valueText: string,
): {asked: QuestionParameter | undefined; parsed: {value?: unknown; error?: string}; missingReason: boolean} {
  const asked = chosen?.key === 'comply' ? parameter : undefined;
  let parsed: {value?: unknown; error?: string} = {};
  try {
    if (asked) parsed = parseParameter(asked, valueText);
  } catch {
    parsed = {error: 'The value is not valid.'};
  }
  return {asked, parsed, missingReason: chosen?.needsReason === true && reason.trim() === ''};
}

export function toResponse(choice: Pick<Choice, 'key' | 'needsReason'>, reason: string, value?: unknown): UnitResponse {
  const {key} = choice;
  const given = choice.needsReason && reason.trim() ? {reason: reason.trim()} : {};
  if (key.startsWith('value:')) return {value: JSON.parse(key.slice(6)), ...given};
  if (key.startsWith('pick:')) return {pick: key.slice(5), ...given};
  return {answer: key, ...(value === undefined ? {} : {value}), ...given};
}

const outcome = (answer: WizardAnswer | undefined) => JSON.stringify([answer?.answer, answer?.value]);

/** The choice the user's stored answers stand for; "mixed" when the members of the unit were answered differently. */
export function givenChoice(
  scope: AnswerScope,
  unit: QuestionUnit,
  choices: Choice[],
): {key: string; reason: string; value?: unknown} | 'mixed' | undefined {
  const stored = (file: WizardAnswersFile, member: QuestionUnit['members'][number]) =>
    file.answers[member.kind]?.[member.item];
  const mine = unit.members.filter(member => stored(scope.file, member)?.by === 'user');
  if (mine.length === 0) return undefined;
  const values = mine.flatMap(member => stored(scope.file, member)!.value ?? []);
  for (const choice of choices) {
    const value = ['comply', 'stricter'].includes(choice.key) ? values[0] : undefined;
    const trial = answerUnit(scope.catalog, scope.file, unit, toResponse(choice, '', value));
    if (!mine.every(member => outcome(stored(trial, member)) === outcome(stored(scope.file, member)))) continue;
    const reason = mine.map(member => stored(scope.file, member)!.reason).find(text => text !== undefined);
    return {key: choice.key, reason: choice.needsReason ? (reason ?? '') : '', ...(value === undefined ? {} : {value})};
  }
  return 'mixed';
}

/** The recommended answer as a response; linked items whose sources differ without an order are left to the user. */
function recommendedResponse(scope: AnswerScope, unit: QuestionUnit): UnitResponse | undefined {
  const level = scope.file.devices.protectionLevel;
  const reason = `Recommended for protection level ${level}`;
  const answer = recommendedAnswer(scope, unit);
  if (unit.type === 'bundle')
    return answer === undefined
      ? undefined
      : toResponse({key: answer, needsReason: bundleNeedsReason(scope, unit, answer)}, reason);
  const records = unitRecords(scope.index, unit);
  if (unit.type === 'group') {
    const state = linkStateOf(records);
    if (state === 'contradict') {
      const pick = pickChoices(scope.catalog, scope.file, unit)[0]?.pick;
      return pick === undefined ? undefined : {pick};
    }
    if (state === 'differ') {
      const value = stricterValue(records);
      return value === undefined ? undefined : {value};
    }
  }
  if (answer === undefined) return undefined;
  const needsReason = records[0]?.answers.find(option => option.id === answer)?.needsReason === true;
  return toResponse({key: answer, needsReason}, reason);
}

/** Members nobody has answered: no answer at all, or a default. "Later" is an answer of the user's own. */
export function unansweredMembers(file: WizardAnswersFile, unit: QuestionUnit) {
  return unit.members.filter(member => file.answers[member.kind]?.[member.item]?.by !== 'user');
}

/** Gives the recommended answer to everything unanswered in the units and leaves every answer of the user as it is. */
export function answerAsRecommended(
  scope: AnswerScope,
  units: QuestionUnit[],
): {file: WizardAnswersFile; answered: number; left: number} {
  let {file} = scope;
  let answered = 0;
  let left = 0;
  for (const unit of units) {
    const missing = unansweredMembers(file, unit);
    if (missing.length === 0) continue;
    const response = recommendedResponse({...scope, file}, unit);
    if (response === undefined) {
      left += 1;
      continue;
    }
    file = answerUnit(scope.catalog, file, unit, response, missing);
    answered += 1;
  }
  return {file, answered, left};
}

/** The question about one item of a linked group or bundle, for answers that belong to a single item. */
export function itemUnit(unit: QuestionUnit, item: string): QuestionUnit {
  return {...unit, id: item, type: 'item', members: unit.members.filter(member => member.item === item)};
}

/** How many distinct items a list of units covers. */
export function itemCount(units: QuestionUnit[]): number {
  return new Set(units.flatMap(unit => unit.members.map(member => member.item))).size;
}
