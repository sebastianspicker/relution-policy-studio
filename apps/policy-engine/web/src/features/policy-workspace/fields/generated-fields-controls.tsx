import type { JSX } from "react";
import { BooleanFieldInput, FieldCaption, FieldResetActions, type FieldControlProps } from "./generated-fields-chrome.js";
import { DraftNumberInput, UnlistedOption } from "./draft-inputs.js";
import { fieldAccessibleName, fieldContainerClass } from "./generated-fields-tree.js";

const NULL_OPTION_VALUE = "null";

export function PrimitiveFieldInput(props: FieldControlProps): JSX.Element {
  if (props.field.enumValues.length > 0) {
    return <EnumFieldInput {...props} />;
  }
  if (props.field.kind === "boolean") {
    return <BooleanFieldInput {...props} />;
  }
  if (props.field.kind === "integer" || props.field.kind === "number") {
    return <NumericFieldInput {...props} />;
  }
  return (
    <div className={fieldContainerClass(props.nested)}>
      <FieldCaption field={props.field} />
      <input aria-label={fieldAccessibleName(props.field)} value={String(props.value ?? "")} onChange={(event) => props.onChange(event.target.value)} />
      <FieldResetActions {...props} />
    </div>
  );
}

function EnumFieldInput(props: FieldControlProps): JSX.Element {
  const selectValue = props.value === null ? NULL_OPTION_VALUE : String(props.value ?? "");
  const change = (value: string): void => {
    if (value === "") props.onClear();
    else if (value === NULL_OPTION_VALUE) props.onSetNull();
    else props.onChange(value);
  };
  return (
    <div className={fieldContainerClass(props.nested)}>
      <FieldCaption field={props.field} />
      <select aria-label={fieldAccessibleName(props.field)} value={selectValue} onChange={(event) => change(event.target.value)}>
        {props.field.required || selectValue === "" ? null : <option value="">Not set</option>}
        <UnlistedOption value={selectValue} options={[...props.field.enumValues, ...(props.field.nullable ? [NULL_OPTION_VALUE] : [])]} />
        {props.field.nullable ? <option value={NULL_OPTION_VALUE}>null</option> : null}
        {props.field.enumValues.map((value) => (
          <option key={value} value={value}>
            {props.field.enumLabels[value] ?? value}
          </option>
        ))}
      </select>
      <FieldResetActions {...props} />
    </div>
  );
}

function NumericFieldInput(props: FieldControlProps): JSX.Element {
  function change(value: number | undefined): void {
    if (value !== undefined) props.onChange(value);
    else if (!props.field.required) props.onClear();
    else if (props.field.nullable) props.onSetNull();
  }
  return (
    <div className={fieldContainerClass(props.nested)}>
      <FieldCaption field={props.field} />
      <DraftNumberInput label={fieldAccessibleName(props.field)} kind={props.field.kind} value={props.value} onChange={change} />
      <FieldResetActions {...props} />
    </div>
  );
}
