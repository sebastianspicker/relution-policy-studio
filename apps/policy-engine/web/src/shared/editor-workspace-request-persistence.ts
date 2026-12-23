/** Persists workspace state while retaining request-epoch and history semantics. */
import type { PolicyWorkspace } from "../../../src/browser/workspace.js";
import { postJson } from "./editor-api-client.js";
import { readJsonResponse } from "./editor-record-utils.js";
import type { WorkspaceRequest, WorkspaceRequestGuard } from "./editor-workspace-request-guard.js";
import type { AppState } from "./editor-contracts.js";
import type { EditorControllerWorkspaceSetters, WorkspaceHistoryEntry } from "./editor-controller-action-contracts.js";
import { mergeWorkspaceServerUpdate, type WorkspaceServerUpdate } from "./editor-workspace-response.js";
import { clearWorkspaceHistory, type WorkspaceHistoryInput } from "./workspace-history.js";

interface WorkspacePersistenceInput {
  readonly currentState: AppState;
  readonly isDirty: boolean;
  readonly guard: WorkspaceRequestGuard;
  readonly historyInput: Pick<WorkspaceHistoryInput, "setUndoStack" | "setRedoStack">;
  readonly setState: EditorControllerWorkspaceSetters["setState"];
  readonly setIsDirty: EditorControllerWorkspaceSetters["setIsDirty"];
  readonly setIsSaving: EditorControllerWorkspaceSetters["setIsSaving"];
  readonly onSavedBeforeAction: () => void;
}

export type PersistedWorkspace = WorkspaceServerUpdate & {
  /** False when the person kept editing during the save; the newer draft is then still unsaved. */
  readonly unedited: boolean;
};

/** Saves the workspace. The server's new revision is adopted in every case, the workspace only while the draft is unedited. */
export function createWorkspacePersistence(input: WorkspacePersistenceInput) {
  async function persistWorkspace(nextWorkspace: PolicyWorkspace, request: WorkspaceRequest): Promise<PersistedWorkspace> {
    if (!input.guard.beginSave()) throw new Error("Another save is still running.");
    input.setIsSaving(true);
    try {
      const response = await postJson("/api/workspace", { workspace: nextWorkspace, expectedRevision: input.currentState.revision });
      const updated = await readJsonResponse<WorkspaceServerUpdate>(response);
      if (!response.ok) throw new Error(JSON.stringify(updated));
      const unedited = input.guard.isUnedited(request);
      if (unedited) {
        input.setState((current) => mergeWorkspaceServerUpdate(current, updated));
        clearWorkspaceHistory(input.historyInput);
      } else {
        adoptSavedRevision(input, nextWorkspace, updated);
      }
      input.setIsDirty(!unedited);
      return { ...updated, unedited };
    } finally {
      input.guard.finishSave();
      input.setIsSaving(false);
    }
  }

  async function ensureSavedWorkspace(request: WorkspaceRequest): Promise<{ readonly workspace: PolicyWorkspace; readonly revision: string }> {
    if (!input.isDirty) return { workspace: input.currentState.workspace, revision: input.currentState.revision };
    const updated = await persistWorkspace(input.currentState.workspace, request);
    input.onSavedBeforeAction();
    return { workspace: updated.workspace, revision: updated.revision };
  }

  return { persistWorkspace, ensureSavedWorkspace };
}

/** The draft moved on during the save: keep it, but build on the revision the server now has. */
function adoptSavedRevision(input: WorkspacePersistenceInput, savedWorkspace: PolicyWorkspace, updated: WorkspaceServerUpdate): void {
  const relabel = (entries: readonly WorkspaceHistoryEntry[]): readonly WorkspaceHistoryEntry[] => entries.map((entry) => ({ ...entry, isDirty: entry.workspace !== savedWorkspace }));
  input.setState((current) => current === undefined ? current : { ...current, revision: updated.revision, sidecar: updated.sidecar ?? current.sidecar });
  input.historyInput.setUndoStack(relabel);
  input.historyInput.setRedoStack(relabel);
}
