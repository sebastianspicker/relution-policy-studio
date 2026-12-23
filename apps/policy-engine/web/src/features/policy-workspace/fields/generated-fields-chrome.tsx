import { errorMessage } from "../../../shared/editor-action-failure.js";
import { useState, type JSX } from "react";
import type { TemplateField } from "../../../../../src/browser/workspace.js";
import { sameJson, STALE_DRAFT_MESSAGE } from "../../../shared/text-draft.js";
import { useTextDraft } from "../../../shared/useTextDraft.js";
import { FieldLabel } from "./field-label.js";
import { SwitchControl } from "../../../ui/SwitchControl.js";
import { formatJsonDraft, parseJsonDraft } from "./generated-fields-json-model.js";
import { fieldAccessibleName, fieldContainerClass, safeFieldId } from "./generated-fields-tree.js";

export type FieldControlProps = {
  field: TemplateField;
  nested: boolean;
  value: unknown;
  onChange: (value: unknown) => void;
  onClear: () => void;
  onSetNull: () => void;
};

export function FieldCaption(props: Pick<FieldControlProps, "field">): JSX.Element {
  const { label, path, description, descriptionSource } = props.field;
  return <FieldLabel label={label} path={path} description={description} source={descriptionSource} />;
}

export function FieldResetActions(props: FieldControlProps): JSX.Element | null {
  if (!props.field.nullable && props.field.required) {
    return null;
  }
  return (
    <div className="inline-actions">
      {props.field.nullable ? (
        <button type="button" aria-label={`Set ${props.field.label} to null`} onClick={props.onSetNull}>
          Null
        </button>
      ) : null}
      {!props.field.required ? (
        <button type="button" aria-label={`Clear ${props.field.label}`} onClick={props.onClear}>
          Clear
        </button>
      ) : null}
    </div>
  );
}

export function BooleanFieldInput(props: FieldControlProps): JSX.Element {
  return (
    <div className={`${fieldContainerClass(props.nested)} checkbox-field`}>
      <FieldCaption field={props.field} />
      <SwitchControl
        checked={props.value === true}
        label={props.field.label}
        onChange={(checked) => props.onChange(checked)}
      />
      <FieldResetActions {...props} />
    </div>
  );
}

export function JsonFieldInput(props: FieldControlProps): JSX.Element {
  const canonicalJson = formatJsonDraft(props.value);
  const { draft, type, reset } = useTextDraft(canonicalJson, sameJson, true);
  const [failure, setError] = useState("");
  const error = failure || (draft.stale ? STALE_DRAFT_MESSAGE : "");

  function applyDraft(): void {
    try {
      const parsed = parseJsonDraft(props.field, draft.text);
      if (parsed !== undefined) {
        props.onChange(parsed);
        setError("");
      } else if (!props.field.required) {
        props.onClear();
        setError("");
      } else if (props.field.nullable) {
        props.onSetNull();
        setError("");
      } else {
        setError(`${props.field.label} is required.`);
      }
    } catch (draftError) {
      setError(errorMessage(draftError));
    }
  }

  return (
    <div className={fieldContainerClass(props.nested, true)}>
      <FieldCaption field={props.field} />
      <textarea
        className="compact-code-textarea"
        aria-label={fieldAccessibleName(props.field)}
        aria-invalid={error.length > 0 || undefined}
        aria-describedby={error.length > 0 ? `${safeFieldId(props.field.path)}-error` : undefined}
        value={draft.text}
        onChange={(event) => type(event.target.value)}
      />
      <div className="inline-actions">
        <button type="button" aria-label={`Apply ${props.field.label} JSON`} onClick={applyDraft}>
          Apply JSON
        </button>
        <button type="button" aria-label={`Reset ${props.field.label} JSON`} onClick={() => {
          reset();
          setError("");
        }}>
          Reset
        </button>
      </div>
      <FieldResetActions {...props} />
      {error.length > 0 ? <p className="warning" id={`${safeFieldId(props.field.path)}-error`} role="alert">{error}</p> : null}
    </div>
  );
}
