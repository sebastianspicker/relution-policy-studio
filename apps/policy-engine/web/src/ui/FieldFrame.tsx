/** Connects field labels, descriptions, requirements, and errors to a single form control. */
import { cloneElement, useId, type JSX, type ReactElement } from "react";

type FieldControlProps = {
  readonly id?: string;
  readonly "aria-describedby"?: string;
  readonly "aria-required"?: boolean;
};

export function FieldFrame(props: {
  readonly children: ReactElement<FieldControlProps>;
  readonly className?: string;
  readonly description?: string;
  readonly footer?: JSX.Element;
  readonly label: string;
  readonly path?: string;
  readonly required?: boolean;
}): JSX.Element {
  const generatedId = useId();
  const controlId = `field-${generatedId.replaceAll(":", "")}`;
  const descriptionId = props.description === undefined ? undefined : `${controlId}-description`;

  return (
    <div className={props.className ?? "field"}>
      <div className="field-main">
        <div className="field-label-row">
          <label className="field-label" htmlFor={controlId}>{props.label}{props.required ? " *" : ""}</label>
        </div>
        {props.description !== undefined ? <span className="field-description" id={descriptionId}>{props.description}</span> : null}
        {props.path !== undefined ? <code className="field-path">{props.path}</code> : null}
      </div>
      <div className="field-control">
        {cloneElement(props.children, {
          id: controlId,
          ...(descriptionId === undefined ? {} : { "aria-describedby": descriptionId }),
          ...(props.required ? { "aria-required": true } : {}),
        })}
      </div>
      {props.footer === undefined ? null : <div className="field-footer">{props.footer}</div>}
    </div>
  );
}
