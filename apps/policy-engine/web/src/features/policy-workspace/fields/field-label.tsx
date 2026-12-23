/** The label row of a configuration field: name, path and an optional info button. */
import type { JSX } from "react";
import { InfoButton } from "./InfoButton.js";

export interface FieldLabelProps {
  readonly label: string;
  readonly path: string;
  readonly required?: boolean;
  readonly description?: string | undefined;
  readonly source?: string | undefined;
  readonly facts?: readonly string[];
}

export function FieldLabel(props: FieldLabelProps): JSX.Element {
  return (
    <div className="field-label-row">
      <span>
        <span className="field-label">{props.label}{props.required ? " *" : ""}</span>
        <code className="field-path">{props.path}</code>
      </span>
      {props.description === undefined ? null : <InfoButton label={props.label} description={props.description} source={props.source} facts={props.facts} />}
    </div>
  );
}
