/** Decides whether optional profile fields should be omitted from Apple payloads. */
import type { AppleSchemaField } from "./apple-schema-types.js";

export function isEmptyOptionalAppleSchemaValue(field: AppleSchemaField, value: unknown): boolean {
  if (String(value ?? "").trim() === "") return true;
  if (field.kind !== "json") return false;
  const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
  return parsed === null || (typeof parsed === "object" && Object.keys(parsed).length === 0);
}
