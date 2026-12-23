/** Edits raw payload JSON with validation feedback before it reaches policy state. */
import { errorMessage } from "../../../shared/editor-action-failure.js";
import type { JSX } from "react";
import { sameJson, STALE_DRAFT_MESSAGE } from "../../../shared/text-draft.js";
import { useTextDraft } from "../../../shared/useTextDraft.js";
import { FieldFrame } from "../../../ui/FieldFrame.js";

export function PayloadJsonEditor(props: {
  payloadJson: string;
  /** Returns whether the payload took the edit. */
  onApply: (payloadJson: string) => boolean;
  onError: (message: string) => void;
}): JSX.Element {
  const { draft, type, reset, settle } = useTextDraft(props.payloadJson, sameJson, true);

  function applyDraft(): void {
    try {
      const parsed = JSON.parse(draft.text.length === 0 ? "{}" : draft.text) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        props.onError("Payload JSON must be an object");
        return;
      }
      if (props.onApply(JSON.stringify(parsed, null, 2))) settle();
    } catch (error) {
      props.onError(errorMessage(error));
    }
  }

  return (
    <FieldFrame
      className="field field-wide payload-json-editor"
      label="Apple payload JSON"
      path="Payload body keys only"
      required
      footer={(
        <div className="payload-json-actions">
          <button type="button" onClick={applyDraft}>Apply payload JSON</button>
          <button type="button" onClick={reset}>Reset</button>
          {draft.stale ? <p className="warning" role="alert">{STALE_DRAFT_MESSAGE}</p> : null}
        </div>
      )}
    >
      <textarea className="payload-json-textarea compact-code-textarea" value={draft.text} onChange={(event) => type(event.target.value)} />
    </FieldFrame>
  );
}
