/** Text, number and choice controls that never rewrite what is being typed. */
import { useState, type JSX } from "react";
import { parseIntegerValue } from "../../../shared/editor-field-values.js";
import { sameJson, sameLines, sameNumber } from "../../../shared/text-draft.js";
import { useTextDraft } from "../../../shared/useTextDraft.js";

export function DraftTextArea(props: { label: string; kind: string; value: string; onChange: (text: string) => void }): JSX.Element {
  const code = props.kind === "json" || props.kind === "data";
  const same = props.kind === "json" ? sameJson : sameLines;
  const { draft, type } = useTextDraft(props.value, same);
  return (
    <>
      <textarea
        aria-label={props.label}
        className={code ? "compact-code-textarea" : "compact-textarea"}
        value={draft.text}
        onChange={(event) => {
          type(event.target.value);
          props.onChange(event.target.value);
        }}
      />
      <NotApplied when={!same(draft.text, props.value)} />
    </>
  );
}

export function DraftNumberInput(props: { label: string; kind: string; value: unknown; onChange: (value: number | undefined) => void }): JSX.Element {
  const stored = String(props.value ?? "");
  const { draft, type, reset } = useTextDraft(stored, sameNumber);
  // While a number is incomplete ("5e"), the browser shows it but reports an empty text.
  const [incomplete, setIncomplete] = useState(false);
  function change({ value: text, validity }: HTMLInputElement): void {
    type(text);
    setIncomplete(validity.badInput);
    if (validity.badInput) return;
    const parsed = props.kind === "integer" ? parseIntegerValue(text) : Number(text);
    if (text === "" || (parsed !== undefined && Number.isFinite(parsed))) props.onChange(text === "" ? undefined : parsed);
  }
  return (
    <>
      <input
        aria-label={props.label}
        type="number"
        step={props.kind === "integer" ? "1" : "any"}
        value={draft.text}
        onBlur={() => {
          setIncomplete(false);
          if (draft.text === "") reset();
        }}
        onChange={(event) => change(event.target)}
      />
      <NotApplied when={incomplete || !sameNumber(draft.text, stored)} />
    </>
  );
}

function NotApplied(props: { when: boolean }): JSX.Element | null {
  return props.when ? <p className="warning" role="status">Not applied: not a valid value.</p> : null;
}

/** Shows a value that the list does not offer instead of letting the browser display the first option as if chosen. */
export function UnlistedOption(props: { value: string; options: readonly string[] }): JSX.Element | null {
  if (props.options.includes(props.value)) return null;
  return <option value={props.value}>{props.value === "" ? "Not set" : `${props.value} (not in the list)`}</option>;
}
