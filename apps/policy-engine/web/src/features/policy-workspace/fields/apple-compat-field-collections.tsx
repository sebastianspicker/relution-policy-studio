/** Renders collection-shaped Apple compatibility controls. */
import type { JSX } from "react";
import type { AppleCompatField } from "../../../../../src/browser/apple.js";
import { objectListRows } from "../../../shared/editor-field-values.js";
import { emptyObjectListRow } from "../../../shared/editor-object-list.js";
import { useRowKeys } from "../../../shared/useTextDraft.js";
import { appleCompatControl, AppleFieldControl } from "./apple-field-control.js";
import { FieldLabel } from "./field-label.js";

export function AppleCompatObjectListInput(props: { field: AppleCompatField; value: unknown; onChange: (value: unknown) => void }): JSX.Element {
  const rows = objectListRows(props.value);
  const { keys, drop } = useRowKeys(rows.length);
  return (
    <div className="field field-wide object-list-field">
      <FieldLabel {...appleCompatControl(props.field).label} />
      <div className="object-list-rows">
        {rows.map((row, rowIndex) => <AppleCompatObjectListRow key={keys[rowIndex]} field={props.field} row={row} rowIndex={rowIndex} rows={rows} onChange={props.onChange} onRemove={() => { drop(rowIndex); props.onChange(rows.filter((_, index) => index !== rowIndex)); }} />)}
      </div>
      <button type="button" onClick={() => props.onChange([...rows, emptyObjectListRow(props.field)])}>Add row</button>
    </div>
  );
}

function AppleCompatObjectListRow(props: { field: AppleCompatField; row: Record<string, unknown>; rowIndex: number; rows: Record<string, unknown>[]; onChange: (value: unknown) => void; onRemove: () => void }): JSX.Element {
  function changeItem(itemId: string, value: unknown): void {
    props.onChange(props.rows.map((candidate, index) => index === props.rowIndex ? { ...candidate, [itemId]: value } : candidate));
  }

  return (
    <div className="object-list-row">
      <div className="object-list-header">
        <strong>{props.field.label} {props.rowIndex + 1}</strong>
        <button type="button" onClick={props.onRemove}>Remove</button>
      </div>
      <div className="object-list-fields">
        {(props.field.itemFields ?? []).map((itemField) => <AppleFieldControl key={itemField.id} field={appleCompatControl(itemField)} value={props.row[itemField.id]} onChange={(value) => changeItem(itemField.id, value)} nested />)}
      </div>
    </div>
  );
}
