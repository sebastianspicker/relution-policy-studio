import {useEffect, useState} from 'react';
import type {QuestionRecord, QuestionUnit} from 'rexp-studio/browser';
import {Alert, Field, Icon, Stamp} from './ui';
import {canVerify, DepartmentBlock, VerifiedBlock} from './WizardUnitExtras';
import {ParameterInput} from './WizardParameter';
import {checkAnswer, choicesOf, givenChoice, itemUnit, toResponse} from './wizard-answers';
import {
  catalogueTitle,
  currentAnswer,
  departmentKinds,
  kindLabel,
  linkStateOf,
  memberRecords,
  QUESTION_HEADING_ID,
  strengthLabels,
  unitKinds,
  unitQuestion,
  unitRecords,
  type WizardContext,
} from './wizard-model';
import {isRange, parameterText, sharedRange, startValue} from './wizard-parameter';
import {useUnsavedAnswer} from './unsaved-answers';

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
  const choices = choicesOf(ctx, unit);
  const existing = currentAnswer(file, unit);
  const parameter =
    unit.type === 'item'
      ? first?.parameter
      : unit.type === 'group'
        ? sharedRange(memberRecords(index, unit))
        : undefined;
  const [given] = useState(() => givenChoice(ctx, unit, choices));
  const [stored, setStored] = useState(() => {
    const prefill = typeof given === 'object' ? given : undefined;
    return {
      choice: prefill?.key ?? '',
      reason: prefill?.reason ?? '',
      valueText: parameterText(parameter, prefill?.value),
    };
  });
  const [choice, setChoice] = useState(stored.choice);
  const [reason, setReason] = useState(stored.reason);
  const [valueText, setValueText] = useState(stored.valueText);
  const [message, setMessage] = useState<{text: string; failed: boolean}>();

  const chosen = choices.find(entry => entry.key === choice);
  const {asked, parsed, missingReason} = checkAnswer(chosen, parameter, reason, valueText);
  const kinds = unitKinds(unit);
  const catalogues = [...new Set(records.map(record => record.catalogue))];
  const answerOf = (kind: string, item: string) => file.answers[kind]?.[item];
  const answeredCount = unit.members.filter(member => answerOf(member.kind, member.item)?.by === 'user').length;

  const unsaved =
    choice !== stored.choice ||
    (chosen?.needsReason === true && reason !== stored.reason) ||
    (asked !== undefined && valueText !== stored.valueText);
  useUnsavedAnswer(unsaved);

  function save() {
    if (!chosen) return;
    const problem = ctx.answer(unit, toResponse(chosen, reason, parsed.value));
    if (!problem) setStored({choice, reason, valueText});
    setMessage(problem ? {text: problem, failed: true} : {text: 'Answer saved.', failed: false});
  }

  return (
    <div className="wizard-panel">
      <button className="wizard-back" onClick={ctx.backToList}>
        <Icon name="back" size={18} />
        Back to the questions
      </button>
      <h3 id={QUESTION_HEADING_ID} tabIndex={-1}>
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
        {given === 'mixed' &&
          stored.choice === '' &&
          ' They have different answers; saving here gives all of them the same one.'}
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
                if (parameter && isRange(parameter) && valueText === '' && entry.key === 'comply')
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
      {asked && <ParameterInput parameter={asked} value={valueText} onChange={setValueText} />}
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
      {unit.type === 'item' && first && <ItemExtras ctx={ctx} unit={unit} record={first} />}
      {unit.type !== 'item' &&
        records.map(record => (
          <ItemDetails key={record.item} ctx={ctx} unit={itemUnit(unit, record.item)} record={record} />
        ))}
    </div>
  );
}

type ItemProps = {ctx: WizardContext; unit: QuestionUnit; record: QuestionRecord};

function hasExtras({ctx, unit, record}: ItemProps): boolean {
  return departmentKinds(ctx.file, unit).length > 0 || (ctx.file.mode === 'detailed' && canVerify(ctx, unit, record));
}

function ItemExtras(props: ItemProps) {
  return (
    <>
      <DepartmentBlock {...props} choices={choicesOf(props.ctx, props.unit)} />
      {props.ctx.file.mode === 'detailed' && <VerifiedBlock {...props} />}
    </>
  );
}

/** One item of a linked group or bundle: departments and device checks belong to single items. */
function ItemDetails(props: ItemProps) {
  const [open, setOpen] = useState(false);
  if (!hasExtras(props)) return null;
  const {ctx, record} = props;
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        Departments and checks for {catalogueTitle(ctx.index, record.catalogue)} {record.ref}
      </summary>
      {open && <ItemExtras {...props} />}
    </details>
  );
}
