/** Parses JSON that will be written again, and refuses whole numbers that would come out changed. */

export class InexactNumberError extends Error {
  override readonly name = "InexactNumberError";
}

/**
 * JavaScript keeps integers exactly only up to 2^53, and nothing above 1.8e308; such a number would be rebuilt as a
 * different value. Decimal fractions are rounded to about 17 digits, as in every program that uses doubles.
 */
export function parseExactJson(text: string): unknown {
  return JSON.parse(text, ((key: string, value: unknown, context?: { readonly source?: string }) => {
    const source = context?.source;
    const whole = source === undefined ? undefined : /^(-?\d+)(?:\.0*)?$/u.exec(source)?.[1];
    if (typeof value === "number" && value !== 0 && (!Number.isFinite(value) || (whole !== undefined && String(value) !== whole))) {
      throw new InexactNumberError(`the number ${source} in "${key}" is too large to be kept exactly`);
    }
    return value;
  }) as (key: string, value: unknown) => unknown) as unknown;
}
