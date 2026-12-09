import {useState} from 'react';
import {ATTESTED_ELSEWHERE, pickChoices} from 'rexp-studio/browser';
import type {QuestionRecord, QuestionUnit, UnitResponse} from 'rexp-studio/browser';
import {Alert, Field, Stamp} from './ui';
import {DepartmentBlock, VerifiedBlock} from './WizardUnitExtras';
import {isRange, parseParameter, ParameterInput, sharedRange, startValue, type Choice} from './WizardParameter';
import {
  catalogueTitle,
  currentAnswer,
  displayValue,
  distinctValues,
  kindLabel,
  linkStateOf,
  stricterValue,
  strengthLabels,
  unitKinds,
  unitQuestion,
  unitRecords,
  universalLabels,
  type WizardContext,
} from './wizard-model';

function choicesOf(ctx: WizardContext, unit: QuestionUnit, records: QuestionRecord[]): Choice[] {
  const {file, index} = ctx;
  const level = file.devices.protectionLevel;
  const bundle = unit.type === 'bundle' ? index.bundles.get(unit.id) : undefined;
  if (bundle) {
    return bundle.answers.map(answer => ({
      key: answer.id,
      label: answer.label,
      effect: answer.effect,
      // A bundle answer may make one of its items deviate, and that item then needs a reason.
      needsReason: unit.members.some(member => {
        const id = answer.applyPer?.[member.item] ?? answer.apply;
        return index.records.get(member.item)?.answers.find(option => option.id === id)?.needsReason === true;
      }),
      recommended: bundle.recommended[level] === answer.id,
    }));
  }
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
        effect: 'Items that ask for less are met as well.',
        needsReason: false,
        recommended: stricter !== undefined && JSON.stringify(stricter) === JSON.stringify(value),
      });
  } else if (state === 'contradict') {
    pickChoices(ctx.catalog, file, unit).forEach(({pick, agrees}, position) => {
      const record = index.records.get(pick);
      if (!record) return;
      const sources = agrees.flatMap(item => index.records.get(item) ?? []);
      own.push({
        key: 'pick:' + pick,
        label: `Follow ${catalogueTitle(index, record.catalogue)} ${record.ref}: ${record.asks}`,
        effect:
          `Sources that comply: ${sources.map(source => `${catalogueTitle(index, source.catalogue)} ${source.ref}`).join(', ')}. ` +
          'Sources that ask something else are recorded as deviations.',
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

function toResponse(key: string, reason: string, value: unknown): UnitResponse {
  const text = reason.trim() || undefined;
  if (key.startsWith('value:')) return {value: JSON.parse(key.slice(6)), reason: text};
  if (key.startsWith('pick:')) return {pick: key.slice(5), reason: text};
  return {answer: key, value, reason: text};
}

/** Items that set only some of the same fields: shown for information, never answered together. */
function PartialLinks({ctx, records}: {ctx: WizardContext; records: QuestionRecord[]}) {
  const {index} = ctx;
  const own = new Set(records.map(record => record.item));
  const linked = [
    ...new Set(records.flatMap(record => record.sameAs.filter(id => id.endsWith('#part')).map(id => id.slice(0, -5)))),
  ].flatMap(id => (own.has(id) ? [] : (index.records.get(id) ?? [])));
  if (linked.length === 0) return null;
  const list = (
    <ul className="wizard-linked">
      {linked.map(record => (
        <li key={record.item}>
          <strong>
            {catalogueTitle(index, record.catalogue)} {record.ref}
          </strong>
          : {record.question}{' '}
          <button className="row-button" onClick={() => ctx.openUnit(record.item)}>
            Open this question
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <h4>Shares fields with</h4>
      {linked.length > 5 ? (
        <details>
          <summary>{linked.length} items</summary>
          {list}
        </details>
      ) : (
        list
      )}
    </>
  );
}

export function UnitPanel({ctx, unit}: {ctx: WizardContext; unit: QuestionUnit}) {
  const {file, index} = ctx;
  const mode = file.mode;
  const bundle = unit.type === 'bundle' ? index.bundles.get(unit.id) : undefined;
  const records = unitRecords(index, unit);
  const first = records[0];
  const choices = choicesOf(ctx, unit, records);
  const existing = currentAnswer(file, unit);
  const prefill = unit.type === 'item' && existing?.by === 'user' ? existing : undefined;
  const [choice, setChoice] = useState(prefill?.answer ?? '');
  const [reason, setReason] = useState(prefill?.reason ?? '');
  const [valueText, setValueText] = useState(prefill?.value === undefined ? '' : JSON.stringify(prefill.value));
  const [message, setMessage] = useState<{text: string; failed: boolean}>();

  const chosen = choices.find(entry => entry.key === choice);
  const parameter = unit.type === 'item' ? first?.parameter : unit.type === 'group' ? sharedRange(records) : undefined;
  const withValue = parameter !== undefined && (choice === 'comply' || choice === 'stricter');
  let parsed: {value?: unknown; error?: string} = {};
  try {
    if (withValue) parsed = parseParameter(parameter, valueText);
  } catch {
    parsed = {error: 'The value is not valid.'};
  }
  const missingReason = chosen?.needsReason === true && reason.trim() === '';
  const kinds = unitKinds(unit);
  const catalogues = [...new Set(records.map(record => record.catalogue))];
  const answerOf = (kind: string, item: string) => file.answers[kind]?.[item];
  const answeredCount = unit.members.filter(member => answerOf(member.kind, member.item)?.by === 'user').length;

  function save() {
    if (!chosen) return;
    const problem = ctx.answer([{unit, response: toResponse(chosen.key, reason, parsed.value)}]);
    setMessage(problem ? {text: problem, failed: true} : {text: 'Answer saved.', failed: false});
  }

  return (
    <div className="wizard-panel">
      <h3>
        {unitQuestion(index, unit)}{' '}
        {(bundle ? false : records.some(record => record.draft)) && <Stamp tone="caution">Generated wording</Stamp>}
      </h3>
      <dl className="wizard-facts">
        {first && (
          <>
            <dt>The source asks</dt>
            <dd>{first.asks}</dd>
            <dt>How strongly</dt>
            <dd>
              {strengthLabels[first.strength]} · {catalogueTitle(index, first.catalogue)} {first.ref}
            </dd>
          </>
        )}
        <dt>Why</dt>
        <dd>{bundle ? bundle.why : first?.why}</dd>
        <dt>Device kinds</dt>
        <dd>
          {kinds.map(kind => kindLabel(ctx, kind)).join(', ')}
          {kinds.length > 1 && ' (answered once for all of them)'}
        </dd>
        {mode !== 'quick' && (
          <>
            <dt>Asked by</dt>
            <dd>
              {catalogues.map(id => catalogueTitle(index, id)).join(', ') || catalogueTitle(index, unit.catalogue)}
            </dd>
          </>
        )}
        {mode === 'detailed' && (
          <>
            <dt>The answer counts for</dt>
            <dd>
              {new Set(unit.members.map(member => member.item)).size} items:{' '}
              {catalogues
                .map(id => `${catalogueTitle(index, id)} ${records.filter(record => record.catalogue === id).length}`)
                .join(', ')}
            </dd>
          </>
        )}
      </dl>

      {mode === 'detailed' &&
        records.map(record =>
          record.sourceText ? (
            <blockquote key={record.item} lang="de" className="wizard-source">
              {record.sourceText}
            </blockquote>
          ) : null,
        )}

      {unit.type === 'group' && (
        <>
          <h4>Linked items</h4>
          {linkStateOf(records) === 'contradict' && (
            <p>These sources contradict each other: no single value satisfies all of them. Choose the one to follow.</p>
          )}
          {linkStateOf(records) === 'differ' && (
            <p>These sources ask for different values. The stricter value also satisfies the others.</p>
          )}
          <ul className="wizard-linked">
            {records.map(record => (
              <li key={record.item}>
                <strong>
                  {catalogueTitle(index, record.catalogue)} {record.ref}
                </strong>
                : {record.asks}
                {record.item !== unit.id && <small>answered by your answer to “{unitQuestion(index, unit)}”</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      {mode !== 'quick' && !bundle && <PartialLinks ctx={ctx} records={records} />}
      {bundle && (
        <>
          <h4>Items this answer covers</h4>
          <ul className="wizard-linked">
            {records.map(record => (
              <li key={record.item}>
                <strong>
                  {catalogueTitle(index, record.catalogue)} {record.ref}
                </strong>
                : {record.question}
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="wizard-current" role="status">
        {answeredCount === 0
          ? existing?.by === 'default'
            ? `Default answer now: ${existing.answer}. Answer it yourself to replace it.`
            : 'No answer from you yet.'
          : `You answered ${answeredCount} of ${unit.members.length} items of this question.`}
      </p>

      <fieldset className="wizard-answers">
        <legend>Your answer</legend>
        {choices.map(entry => (
          <label className="wizard-option" key={entry.key}>
            <input
              type="radio"
              name={'wizard-answer-' + unit.id}
              checked={choice === entry.key}
              onChange={() => {
                setChoice(entry.key);
                if (parameter && isRange(parameter) && valueText === '' && ['comply', 'stricter'].includes(entry.key))
                  setValueText(startValue(parameter));
                setMessage(undefined);
              }}
            />
            <span>
              {entry.label}{' '}
              {entry.recommended && <Stamp tone="ok">Recommended for {file.devices.protectionLevel}</Stamp>}
              {entry.effect && <small>{entry.effect}</small>}
              {mode === 'detailed' &&
                entry.sets?.map((set, position) => (
                  <small key={position}>
                    Sets <code>{set.target}</code>: <code>{JSON.stringify(set.values)}</code>
                    {set.platform ? ` (${set.platform})` : ''}
                  </small>
                ))}
            </span>
          </label>
        ))}
      </fieldset>
      {withValue && <ParameterInput parameter={parameter} value={valueText} onChange={setValueText} />}
      {parsed.error && <Alert>{parsed.error}</Alert>}
      {chosen?.needsReason && (
        <Field label="Reason (required for this answer)">
          <textarea value={reason} rows={3} onChange={event => setReason(event.target.value)} />
        </Field>
      )}
      <button className="primary" disabled={!chosen || missingReason || parsed.error !== undefined} onClick={save}>
        Save answer
      </button>
      {missingReason && <p className="muted">Write a reason to save this answer.</p>}
      {message?.failed && <Alert>{message.text}</Alert>}
      {message && !message.failed && <p role="status">{message.text}</p>}
      {unit.type === 'item' && first && <DepartmentBlock ctx={ctx} unit={unit} record={first} choices={choices} />}
      {mode === 'detailed' && unit.type === 'item' && first && <VerifiedBlock ctx={ctx} unit={unit} record={first} />}
    </div>
  );
}
