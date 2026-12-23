/** One control for an Apple payload field, shared by the schema profiles and the compatibility settings. */
import { errorMessage } from "../../../shared/editor-action-failure.js";
import { useState, type JSX } from "react";
import type { AppleCompatField, AppleCompatObjectField, AppleSchemaField } from "../../../../../src/browser/apple.js";
import type { JsonRecord } from "../../../shared/editor-contracts.js";
import { textAreaValue } from "../../../shared/editor-field-values.js";
import { entriesToRecord, nextHeaderName, replaceKeyValueEntry, shownKeyValueEntries, type KeyValueEntry } from "../../../shared/editor-record-utils.js";
import { SwitchControl } from "../../../ui/SwitchControl.js";
import { DraftNumberInput, DraftTextArea, UnlistedOption } from "./draft-inputs.js";
import { FieldLabel, type FieldLabelProps } from "./field-label.js";
import { fieldContainerClass } from "./generated-fields-tree.js";

const OMITTED = "__OMIT__";
const CODE_OR_LIST = ["list", "json", "data", "textarea"];

interface AppleControlField {
  readonly kind: string;
  readonly options: readonly string[];
  /** The key can be left out of the payload, so "Omit" is offered. */
  readonly omittable: boolean;
  readonly wideText: boolean;
  readonly label: FieldLabelProps;
}

/** Applies an edit, or reports why the payload cannot take it and leaves the payload as it is. */
export function applyAppleEdit(props: { onChange: (details: JsonRecord) => void; onError: (message: string) => void }, edit: () => JsonRecord): boolean {
  try {
    props.onChange(edit());
    return true;
  } catch (error) {
    props.onError(errorMessage(error));
    return false;
  }
}

export function appleSchemaControl(field: AppleSchemaField): AppleControlField {
  return {
    kind: field.kind,
    options: field.enumValues,
    omittable: !field.required,
    wideText: false,
    label: {
      label: field.title,
      path: field.path,
      required: field.required,
      description: field.description,
      source: "Apple device-management schema",
      facts: [`Apple payload key: ${field.payloadKey}`, `Required: ${String(field.required)}`, ...valueFacts(field.defaultValue, field.enumValues)],
    },
  };
}

export function appleCompatControl(field: AppleCompatField | AppleCompatObjectField): AppleControlField {
  const options = field.options ?? [];
  return {
    kind: field.kind,
    options,
    omittable: false,
    wideText: true,
    label: {
      label: field.label,
      path: field.id,
      description: field.description,
      source: "Apple profile payload",
      facts: [...(field.payloadKey === undefined ? [] : [`Apple payload key: ${field.payloadKey}`]), ...valueFacts(field.defaultValue, options)],
    },
  };
}

function valueFacts(defaultValue: unknown, options: readonly string[]): string[] {
  const text = typeof defaultValue === "string" ? defaultValue : String(JSON.stringify(defaultValue));
  return [`Default: ${text.length > 80 ? `${text.slice(0, 77)}...` : text}`, ...(options.length > 0 ? [`Options: ${options.join(", ")}`] : [])];
}

export function AppleFieldControl(props: { field: AppleControlField; value: unknown; onChange: (value: unknown) => void; nested?: boolean }): JSX.Element {
  const { kind, wideText } = props.field;
  const wide = wideText && (CODE_OR_LIST.includes(kind) || kind === "key-value-list");
  const isSwitch = kind === "boolean" && !props.field.omittable;
  return (
    <div className={`${fieldContainerClass(props.nested === true, wide)}${isSwitch ? " checkbox-field" : ""}`}>
      <FieldLabel {...props.field.label} />
      <Control {...props} />
    </div>
  );
}

function Control({ field, value, onChange }: { field: AppleControlField; value: unknown; onChange: (value: unknown) => void }): JSX.Element {
  const label = `${field.label.label} (${field.label.path})`;
  const { kind, omittable } = field;
  if (field.options.length > 0 || (kind === "boolean" && omittable)) return <ChoiceInput field={field} label={label} value={value} onChange={onChange} />;
  if (kind === "boolean") return <SwitchControl checked={value === true} label={label} onChange={onChange} />;
  if (kind === "key-value-list") return <KeyValueListInput value={value} onChange={onChange} />;
  if (kind === "integer" || kind === "number") return <DraftNumberInput label={label} kind={kind} value={value} onChange={onChange} />;
  if (CODE_OR_LIST.includes(kind)) return <DraftTextArea label={label} kind={kind} value={textAreaValue(value)} onChange={onChange} />;
  return <input aria-label={label} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} />;
}

function ChoiceInput(props: { field: AppleControlField; label: string; value: unknown; onChange: (value: unknown) => void }): JSX.Element {
  const isBoolean = props.field.options.length === 0;
  const options = [...(props.field.omittable ? [OMITTED] : []), ...(isBoolean ? ["false", "true"] : props.field.options)];
  const selected = props.value === undefined && props.field.omittable ? OMITTED : String(props.value ?? "");
  return (
    <select
      aria-label={props.label}
      value={selected}
      onChange={({ target }) => props.onChange(target.value === OMITTED ? undefined : isBoolean ? target.value === "true" : target.value)}
    >
      <UnlistedOption value={selected} options={options} />
      {options.map((option) => <option key={option} value={option}>{option === OMITTED ? "Omit" : option}</option>)}
    </select>
  );
}

function KeyValueListInput(props: { value: unknown; onChange: (value: unknown) => void }): JSX.Element {
  const [draft, setDraft] = useState<KeyValueEntry[]>([]);
  const entries = shownKeyValueEntries(draft, props.value);
  function change(next: KeyValueEntry[]): void {
    setDraft(next);
    props.onChange(entriesToRecord(next));
  }
  function changeEntry(index: number, key: string, value: string): void {
    change(replaceKeyValueEntry(entries, index, { key, value }));
  }
  return (
    <div className="key-value-list">
      {entries.map((entry, index) => (
        <div className="key-value-row" key={index}>
          <input aria-label="Header name" value={entry.key} onChange={(event) => changeEntry(index, event.target.value, entry.value)} />
          <input aria-label="Header value" value={entry.value} onChange={(event) => changeEntry(index, entry.key, event.target.value)} />
          <button type="button" onClick={() => change(entries.filter((_, currentIndex) => currentIndex !== index))}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => change([...entries, { key: nextHeaderName(entries), value: "" }])}>Add header</button>
    </div>
  );
}
