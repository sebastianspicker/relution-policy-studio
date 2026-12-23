/** Parses and serializes scalar values shared by Apple profile editors. */

export type AppleProfileScalarValueKind = "string" | "textarea" | "boolean" | "integer" | "number" | "list" | "json";

export function parseAppleInteger(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  const rawValue = String(value ?? "0").trim();
  if (!/^-?\d+$/u.test(rawValue)) return undefined;
  const parsed = Number(rawValue);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function parseAppleFiniteNumber(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? "0"));
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseAppleJsonFieldValue(value: unknown, defaultValue: unknown): unknown {
  // The default of a JSON field is itself JSON text ("{}"), so it must not be quoted again.
  const source = value ?? defaultValue;
  const text = typeof source === "string" ? source : JSON.stringify(source);
  return JSON.parse(text.length === 0 ? "null" : text) as unknown;
}

const EXPECTED_TYPES: Readonly<Record<string, readonly [string, (value: unknown) => boolean]>> = {
  boolean: ["true or false", (value) => typeof value === "boolean"],
  integer: ["a whole number", (value) => Number.isSafeInteger(value)],
  number: ["a number", (value) => typeof value === "number"],
  list: ["a list", Array.isArray],
  "object-list": ["a list", Array.isArray],
  json: ["an object or a list", (value) => typeof value === "object" && value !== null],
  "key-value-list": ["an object", (value) => typeof value === "object" && value !== null && !Array.isArray(value)],
};

/** Refuses a submitted payload value whose type is not the one of its field. */
export function assertPayloadType(kind: string, key: string, value: unknown): void {
  const [expected, matches] = EXPECTED_TYPES[kind] ?? ["text", (entry: unknown) => typeof entry === "string"];
  if (!matches(value)) throw new Error(`"${key}" must be ${expected}, not ${JSON.stringify(value)}.`);
}

/** A stored value of the wrong type comes back as it is: in its place, the default would look like what the payload says. */
export function appleScalarValueFromPayload(
  kind: AppleProfileScalarValueKind,
  value: unknown,
  defaultValue: unknown,
  listValue: (value: unknown) => string[],
): unknown {
  switch (kind) {
    case "boolean":
    case "integer":
    case "number":
      return value ?? defaultValue;
    case "list":
      return listValue(value);
    case "json":
      return value === undefined && typeof defaultValue === "string" ? defaultValue : JSON.stringify(value ?? defaultValue, null, 2);
    default:
      return typeof value === "string" ? value : String(value ?? "");
  }
}
