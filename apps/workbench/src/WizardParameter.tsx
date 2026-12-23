import type {QuestionParameter} from 'rexp-studio/browser';
import {Field} from './ui';
import {displayValue} from './wizard-model';
import {isRange} from './wizard-parameter';

function rangeWords(parameter: QuestionParameter): string {
  const {minimum, maximum} = parameter;
  if (minimum !== undefined && maximum !== undefined) return `The source asks a value from ${minimum} to ${maximum}.`;
  if (minimum !== undefined) return `The source asks at least ${minimum}; a higher value is stricter.`;
  if (maximum !== undefined) return `The source asks at most ${maximum}; a lower value is stricter.`;
  return 'The source asks no fixed limit.';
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
