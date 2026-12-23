/** Converts Apple compatibility object-list fields to and from payload arrays. */
import type { AppleCompatField, AppleCompatObjectField, JsonRecord } from "./apple-compat-types.js";
import { asRecord } from "../platform/serialization/json-guards.js";
import { normalizeScalarValue } from "./apple-compat-scalar-values.js";
import { samePayloadValue } from "./apple-stored-payload.js";

/**
 * Payload rows after an edit. A row that still shows the same values is taken over unchanged; an edited row keeps the
 * keys the form does not know. While no row was added or removed, a row that is still in its place is matched first:
 * during typing, another row can show the same values for a moment.
 */
export function changedObjectListRows(
  field: AppleCompatField,
  storedRows: unknown,
  rows: unknown,
  fromPayload: (field: AppleCompatField, value: unknown) => unknown,
  toPayload: (field: AppleCompatObjectField, value: unknown) => unknown,
): JsonRecord[] {
  const stored = Array.isArray(storedRows) ? storedRows.map((row) => asRecord(row) ?? {}) : [];
  const shown = fromPayload(field, stored) as JsonRecord[];
  const next = Array.isArray(rows) ? rows.map((row) => asRecord(row) ?? {}) : [];
  const unused = new Set(stored.keys());
  const inPlace = next.map((row, index) => next.length === stored.length && samePayloadValue(shown[index], row));
  inPlace.forEach((same, index) => { if (same) unused.delete(index); });
  const same = next.map((row, place) => {
    const match = inPlace[place] ? place : [...unused].find((index) => samePayloadValue(shown[index], row));
    if (match !== undefined) unused.delete(match);
    return match;
  });
  return next.map((row, index) => {
    const match = same[index];
    if (match !== undefined) return stored[match]!;
    const isEdit = next.length === stored.length && unused.has(index);
    const edited: JsonRecord = isEdit ? { ...stored[index] } : {};
    for (const itemField of field.itemFields ?? []) {
      if (itemField.payloadKey === undefined || (isEdit && samePayloadValue(normalizeScalarValue(itemField, shown[index]?.[itemField.id]), row[itemField.id]))) continue;
      const value = toPayload(itemField, row[itemField.id] ?? itemField.defaultValue);
      if (value === undefined || value === "" || samePayloadValue(value, []) || samePayloadValue(value, {})) delete edited[itemField.payloadKey];
      else edited[itemField.payloadKey] = value;
    }
    return edited;
  });
}

export function objectListFieldValueFromPayload(
  field: AppleCompatField,
  value: unknown,
  fieldValue: (field: AppleCompatObjectField, value: unknown) => unknown,
): JsonRecord[] {
  return mapObjectListRows(field, value, (itemField, input) => {
    const payloadValue = itemField.payloadKey === undefined ? undefined : input[itemField.payloadKey];
    return payloadValue === undefined ? [itemField.id, itemField.defaultValue] : [itemField.id, fieldValue(itemField, payloadValue)];
  });
}

export function objectListValue(field: AppleCompatField, value: unknown): JsonRecord[] {
  return mapObjectListRows(field, value, (itemField, input) => [
    itemField.id,
    normalizeScalarValue(itemField, input[itemField.id] ?? itemField.defaultValue),
  ]);
}

function mapObjectListRows(
  field: AppleCompatField,
  value: unknown,
  itemValue: (itemField: AppleCompatObjectField, input: JsonRecord) => readonly [string, unknown] | undefined,
): JsonRecord[] {
  const rows = Array.isArray(value) ? value : [];
  return rows.map((entry) => objectListRow(field, asRecord(entry) ?? {}, itemValue));
}

function objectListRow(
  field: AppleCompatField,
  input: JsonRecord,
  itemValue: (itemField: AppleCompatObjectField, input: JsonRecord) => readonly [string, unknown] | undefined,
): JsonRecord {
  const output: JsonRecord = {};
  for (const itemField of field.itemFields ?? []) {
    const item = itemValue(itemField, input);
    if (item !== undefined) {
      output[item[0]] = item[1];
    }
  }
  return output;
}
