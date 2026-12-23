/** Order of numeric limits. No node: imports, the browser shares this file. */

/** Delays, where 0 means "at once". For every other upper limit 0 switches the limit off. */
const ZERO_IS_STRICTEST = new Set(["askForPasswordDelay", "maxGracePeriod", "maxGracePeriodMinutes"]);

/** True when an upper limit of 0 is a real, strictest limit for the field at a dotted path or JSON pointer. */
function zeroIsStrictest(path: string): boolean {
  return ZERO_IS_STRICTEST.has(path.split(/[./]/u).at(-1) ?? "");
}

/** Whether `value` is as strict as `limit` or stricter. */
export function withinLimit(operator: "atLeast" | "atMost", path: string, value: number, limit: number): boolean {
  if (operator === "atLeast") return value >= limit;
  return value <= limit && (value > 0 || limit === 0 || zeroIsStrictest(path));
}
