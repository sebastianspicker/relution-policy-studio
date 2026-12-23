/** Maintains bounded undo snapshots for meaningful workspace mutations. */
import type { Dispatch, SetStateAction } from "react";
import type { AppState, EditorActionResult, Selection } from "./editor-contracts.js";
import type { WorkspaceHistoryEntry } from "./editor-controller-action-contracts.js";

// Keeps undo useful without retaining large workspace snapshots for the whole session.
export const WORKSPACE_HISTORY_LIMIT = 20;

export interface WorkspaceHistoryInput {
  readonly currentState: AppState;
  readonly isDirty: boolean;
  readonly selection: Selection | undefined;
  readonly undoStack: readonly WorkspaceHistoryEntry[];
  readonly redoStack: readonly WorkspaceHistoryEntry[];
  readonly setState: Dispatch<SetStateAction<AppState | undefined>>;
  readonly setSelection: Dispatch<SetStateAction<Selection | undefined>>;
  readonly setIsDirty: Dispatch<SetStateAction<boolean>>;
  readonly setStatus: Dispatch<SetStateAction<string>>;
  readonly setLastActionResult: Dispatch<SetStateAction<EditorActionResult | undefined>>;
  readonly setUndoStack: Dispatch<SetStateAction<readonly WorkspaceHistoryEntry[]>>;
  readonly setRedoStack: Dispatch<SetStateAction<readonly WorkspaceHistoryEntry[]>>;
}

/** Typing into one field without a longer pause is undone in one step. */
const TYPING_PAUSE_MS = 1_000;

/**
 * Records a bounded snapshot and clears redo because a new branch invalidates it. `typedIn` is the control that has the
 * focus; a switch, a list or a button is not typed in, so each of its changes stays a step of its own.
 */
export function pushUndoState(input: WorkspaceHistoryInput, typedIn?: Element | null): void {
  const edit = typedIn?.matches("textarea,input:not([type=checkbox])") === true ? typedIn : undefined;
  const at = Date.now();
  input.setUndoStack((current) => {
    const last = current.at(-1);
    return edit !== undefined && last?.edit === edit && last.selection === input.selection && at - last.at! < TYPING_PAUSE_MS
      ? [...current.slice(0, -1), { ...last, at }]
      : [...current, { ...currentHistoryEntry(input), edit, at }].slice(-WORKSPACE_HISTORY_LIMIT);
  });
  input.setRedoStack([]);
}

export function clearWorkspaceHistory(input: Pick<WorkspaceHistoryInput, "setUndoStack" | "setRedoStack">): void {
  input.setUndoStack([]);
  input.setRedoStack([]);
}

function currentHistoryEntry(input: WorkspaceHistoryInput): WorkspaceHistoryEntry {
  return { workspace: input.currentState.workspace, selection: input.selection, isDirty: input.isDirty };
}
