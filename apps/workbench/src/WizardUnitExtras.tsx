import {useState} from 'react';
import {INSTITUTION_KIND} from 'rexp-studio/browser';
import type {QuestionParameter, QuestionRecord, QuestionUnit, WizardDepartment} from 'rexp-studio/browser';
import {Alert, Field} from './ui';
import {isRange, parseParameter, ParameterInput, startValue, type Choice} from './WizardParameter';
import {departmentKinds, kindLabel, unitKinds, type WizardContext} from './wizard-model';

type Message = {text: string; failed: boolean} | undefined;

function Feedback({message}: {message: Message}) {
  if (!message) return null;
  return message.failed ? <Alert>{message.text}</Alert> : <p role="status">{message.text}</p>;
}

function DepartmentRow({
  ctx,
  kind,
  department,
  record,
  choices,
  parameter,
  heading,
}: {
  ctx: WizardContext;
  kind: string;
  department: WizardDepartment;
  record: QuestionRecord;
  choices: Choice[];
  parameter: QuestionParameter | undefined;
  heading: string;
}) {
  const own = ctx.file.departmentAnswers?.[kind]?.[department.id]?.[record.item];
  const [choice, setChoice] = useState(own?.answer ?? '');
  const [reason, setReason] = useState(own?.reason ?? '');
  const [valueText, setValueText] = useState(own?.value === undefined ? '' : JSON.stringify(own.value));
  const [message, setMessage] = useState<Message>();
  const chosen = choices.find(entry => entry.key === choice);
  const withValue = parameter !== undefined && (choice === 'comply' || choice === 'stricter');
  let parsed: {value?: unknown; error?: string} = {};
  try {
    if (withValue) parsed = parseParameter(parameter, valueText);
  } catch {
    parsed = {error: 'The value is not valid.'};
  }
  const missingReason = chosen?.needsReason === true && reason.trim() === '';

  function save() {
    const text = reason.trim();
    const problem = ctx.answerDepartment(
      kind,
      department.id,
      record.item,
      choice === ''
        ? undefined
        : {
            answer: choice,
            ...(parsed.value === undefined ? {} : {value: parsed.value}),
            ...(chosen?.needsReason && text ? {reason: text} : {}),
          },
    );
    setMessage(problem ? {text: problem, failed: true} : {text: 'Department answer saved.', failed: false});
  }

  return (
    <fieldset className="wizard-department">
      <legend>{heading}</legend>
      <Field label={`Answer for ${heading}`}>
        <select
          value={choice}
          onChange={event => {
            setChoice(event.target.value);
            if (
              parameter &&
              isRange(parameter) &&
              valueText === '' &&
              ['comply', 'stricter'].includes(event.target.value)
            )
              setValueText(startValue(parameter));
            setMessage(undefined);
          }}
        >
          <option value="">Same as above</option>
          {choices.map(entry => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
      </Field>
      {withValue && <ParameterInput parameter={parameter} value={valueText} onChange={setValueText} />}
      {parsed.error && <Alert>{parsed.error}</Alert>}
      {chosen?.needsReason && (
        <Field label={`Reason for ${heading} (required for this answer)`}>
          <textarea value={reason} rows={2} onChange={event => setReason(event.target.value)} />
        </Field>
      )}
      <button disabled={missingReason || parsed.error !== undefined} onClick={save}>
        Save for {heading}
      </button>
      <Feedback message={message} />
    </fieldset>
  );
}

/** Answers of one item per department, for the kinds of the unit that have departments. */
export function DepartmentBlock({
  ctx,
  unit,
  record,
  choices,
}: {
  ctx: WizardContext;
  unit: QuestionUnit;
  record: QuestionRecord;
  choices: Choice[];
}) {
  const kinds = departmentKinds(ctx.file, unit);
  if (kinds.length === 0) return null;
  return (
    <section className="wizard-departments">
      <h4>Departments</h4>
      <p className="muted">
        A department that answers differently gets its own policy package; the others follow the answer above.
      </p>
      {kinds.flatMap(({kind, departments}) =>
        departments.map(department => (
          <DepartmentRow
            key={`${kind}/${department.id}`}
            ctx={ctx}
            kind={kind}
            department={department}
            record={record}
            choices={choices}
            parameter={record.parameter}
            heading={unitKinds(unit).length > 1 ? `${department.name} (${kindLabel(ctx, kind)})` : department.name}
          />
        )),
      )}
    </section>
  );
}

const RESULTS = [
  ['', 'Not checked'],
  ['pass', 'Passed'],
  ['fail', 'Failed'],
] as const;

function VerifiedRow({ctx, kind, record}: {ctx: WizardContext; kind: string; record: QuestionRecord}) {
  const mark = ctx.file.verified?.[kind]?.[record.item];
  const [result, setResult] = useState<string>(mark?.result ?? '');
  const [at, setAt] = useState(mark?.at ?? new Date().toISOString().slice(0, 10));
  const [device, setDevice] = useState(mark?.device ?? '');
  const [note, setNote] = useState(mark?.note ?? '');
  const [message, setMessage] = useState<Message>();
  const label = kindLabel(ctx, kind);

  function save() {
    ctx.verify(
      kind,
      record.item,
      result === ''
        ? undefined
        : {
            result: result as 'pass' | 'fail',
            at,
            ...(device.trim() ? {device: device.trim()} : {}),
            ...(note.trim() ? {note: note.trim()} : {}),
          },
    );
    setMessage({text: result === '' ? 'Mark removed.' : 'Mark saved.', failed: false});
  }

  return (
    <fieldset className="wizard-department">
      <legend>{label}</legend>
      <div className="wizard-grid">
        <Field label={`Result on ${label}`}>
          <select
            value={result}
            onChange={event => {
              setResult(event.target.value);
              setMessage(undefined);
            }}
          >
            {RESULTS.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </Field>
        {result !== '' && (
          <>
            <Field label={`Date of the check on ${label}`}>
              <input type="date" value={at} onChange={event => setAt(event.target.value)} />
            </Field>
            <Field label={`Device name on ${label}`}>
              <input value={device} onChange={event => setDevice(event.target.value)} />
            </Field>
            <Field label={`Note on ${label}`}>
              <input value={note} onChange={event => setNote(event.target.value)} />
            </Field>
          </>
        )}
      </div>
      <button disabled={result !== '' && at === ''} onClick={save}>
        Save the check for {label}
      </button>
      <Feedback message={message} />
    </fieldset>
  );
}

/** Device-check marks of one answered item, per device kind of the unit. */
export function VerifiedBlock({ctx, unit, record}: {ctx: WizardContext; unit: QuestionUnit; record: QuestionRecord}) {
  const kinds = unitKinds(unit).filter(
    kind => kind !== INSTITUTION_KIND && ctx.file.answers[kind]?.[record.item] !== undefined,
  );
  if (kinds.length === 0) return null;
  return (
    <section className="wizard-departments">
      <h4>Checked on a device</h4>
      {record.checks && record.checks.length > 0 && (
        <>
          <p className="muted">What to check on the device:</p>
          <ul className="wizard-linked">
            {record.checks.map(check => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </>
      )}
      {kinds.map(kind => (
        <VerifiedRow key={kind} ctx={ctx} kind={kind} record={record} />
      ))}
    </section>
  );
}
