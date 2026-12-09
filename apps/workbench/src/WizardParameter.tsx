import type {QuestionParameter, QuestionRecord, QuestionSet} from 'rexp-studio/browser';
import {Field} from './ui';
import {displayValue} from './wizard-model';

export interface Choice {
  key: string;
  label: string;
  effect?: string;
  needsReason: boolean;
  recommended: boolean;
  sets?: readonly QuestionSet[];
}

/** An empty text means "keep the item's own value". */
export function parseParameter(parameter: QuestionParameter, text: string): {value?: unknown; error?: string} {
  if (text === '') return {};
  if (parameter.allowedValues !== undefined || parameter.valueType === 'boolean') return {value: JSON.parse(text)};
  if (parameter.valueType === 'string') return {value: text};
  const value = Number(text);
  if (Number.isNaN(value) || (parameter.valueType === 'integer' && !Number.isInteger(value)))
    return {error: `Enter ${parameter.valueType === 'integer' ? 'a whole number' : 'a number'}.`};
  if (
    (parameter.minimum !== undefined && value < parameter.minimum) ||
    (parameter.maximum !== undefined && value > parameter.maximum)
  )
    return {error: `The value must be between ${parameter.minimum ?? 'any'} and ${parameter.maximum ?? 'any'}.`};
  return {value};
}

/** A number the source limits without listing values: the user may choose any value that is not below (or above) the limit. */
export function isRange(parameter: QuestionParameter): boolean {
  return (
    parameter.allowedValues === undefined && (parameter.valueType === 'integer' || parameter.valueType === 'number')
  );
}

/** The parameter a group shares when every member states the same range; otherwise none. */
export function sharedRange(records: QuestionRecord[]): QuestionParameter | undefined {
  const [first] = records;
  const same = (a: QuestionParameter, b: QuestionParameter) =>
    a.valueType === b.valueType &&
    a.minimum === b.minimum &&
    a.maximum === b.maximum &&
    a.defaultValue === b.defaultValue;
  return first?.parameter &&
    isRange(first.parameter) &&
    records.every(r => r.parameter && same(first.parameter!, r.parameter))
    ? first.parameter
    : undefined;
}

function rangeWords(parameter: QuestionParameter): string {
  const {minimum, maximum} = parameter;
  if (minimum !== undefined && maximum !== undefined) return `The source asks a value from ${minimum} to ${maximum}.`;
  if (minimum !== undefined) return `The source asks at least ${minimum}; a higher value is stricter.`;
  if (maximum !== undefined) return `The source asks at most ${maximum}; a lower value is stricter.`;
  return 'The source asks no fixed limit.';
}

export function startValue(parameter: QuestionParameter): string {
  return String(parameter.defaultValue ?? parameter.minimum ?? parameter.maximum ?? '');
}

export function ParameterInput({
  parameter,
  value,
  onChange,
}: {
  parameter: QuestionParameter;
  value: string;
  onChange: (text: string) => void;
}) {
  const options = parameter.valueType === 'boolean' ? [true, false] : parameter.allowedValues;
  const range = isRange(parameter);
  return (
    <Field label={range ? 'Your value' : 'Value (leave empty for the value the source asks)'}>
      {options ? (
        <select value={value} onChange={event => onChange(event.target.value)}>
          <option value="">As the source asks</option>
          {options.map(option => (
            <option key={JSON.stringify(option)} value={JSON.stringify(option)}>
              {displayValue(option)}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={parameter.valueType === 'string' ? 'text' : 'number'}
          min={parameter.minimum}
          max={parameter.maximum}
          value={value}
          onChange={event => onChange(event.target.value)}
        />
      )}
      {range && <small>{rangeWords(parameter)}</small>}
    </Field>
  );
}
