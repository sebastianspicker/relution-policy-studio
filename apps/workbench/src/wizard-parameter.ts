import type {QuestionParameter, QuestionRecord} from 'rexp-studio/browser';

/** An empty text means "keep the item's own value". */
export function parseParameter(parameter: QuestionParameter, text: string): {value?: unknown; error?: string} {
  if (text === '') return {};
  if (isListed(parameter)) return {value: JSON.parse(text)};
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

/** The text that `parseParameter` turns back into the same value. */
export function parameterText(parameter: QuestionParameter | undefined, value: unknown): string {
  if (value === undefined) return '';
  return typeof value === 'string' && parameter !== undefined && !isListed(parameter) ? value : JSON.stringify(value);
}

function isListed(parameter: QuestionParameter): boolean {
  return parameter.allowedValues !== undefined || parameter.valueType === 'boolean';
}

/** A number the source limits without listing values: the user may choose any value that is not below (or above) the limit. */
export function isRange(parameter: QuestionParameter): boolean {
  return (
    parameter.allowedValues === undefined && (parameter.valueType === 'integer' || parameter.valueType === 'number')
  );
}

/**
 * The range a group shares: what every member with a parameter accepts, when they ask the same. There is none when a
 * device kind has no such member, because the value would not reach it, or when only one value is left.
 */
export function sharedRange(members: {kind: string; record: QuestionRecord}[]): QuestionParameter | undefined {
  const parameters = members.flatMap(member => member.record.parameter ?? []);
  const [first] = parameters;
  const covered = new Set(members.filter(member => member.record.parameter).map(member => member.kind));
  if (!first || members.some(member => !covered.has(member.kind))) return undefined;
  const same = (other: QuestionParameter) =>
    isRange(other) && other.valueType === first.valueType && other.defaultValue === first.defaultValue;
  if (!parameters.every(same)) return undefined;
  const minimum = Math.max(...parameters.map(parameter => parameter.minimum ?? -Infinity));
  const maximum = Math.min(...parameters.map(parameter => parameter.maximum ?? Infinity));
  if (minimum >= maximum) return undefined;
  const {minimum: _minimum, maximum: _maximum, ...shared} = first;
  return {...shared, ...(minimum === -Infinity ? {} : {minimum}), ...(maximum === Infinity ? {} : {maximum})};
}

export function startValue(parameter: QuestionParameter): string {
  return String(parameter.defaultValue ?? parameter.minimum ?? parameter.maximum ?? '');
}
