/** Converts plist-compatible Apple schema payload values to the JSON editor representation. */
import { isPlistDataValue } from "./plist-types.js";

export function appleSchemaDataValueFromPayload(value: unknown): string {
  return isPlistDataValue(value) ? value.base64 : String(value ?? "");
}
