/** Debounces validation of changed editor workspaces. */
import { errorMessage } from "../../shared/editor-action-failure.js";
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { PolicyWorkspace, WorkspaceValidationResult } from "../../../../src/browser/workspace.js";
import { postJson } from "../../shared/editor-api-client.js";
import { readJsonResponse } from "../../shared/editor-record-utils.js";
import type { AppState } from "../../shared/editor-contracts.js";

const LIVE_VALIDATION_DELAY_MS = 250;

/** Revalidates a changed workspace after the existing debounce interval. */
export function useEditorWorkspaceLiveValidation(
  state: AppState | undefined,
  setState: Dispatch<SetStateAction<AppState | undefined>>,
  setStatus: Dispatch<SetStateAction<string>>,
): void {
  const validated = useRef<PolicyWorkspace | undefined>(undefined);
  useEffect(() => {
    // The first workspace arrives with its validation. Every later one is checked, also after undo back to the saved state.
    if (state === undefined || validated.current === undefined || validated.current === state.workspace) {
      validated.current = state?.workspace;
      return;
    }
    validated.current = state.workspace;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void postJson("/api/workspace/validate", { workspace: state.workspace }).then(async (response) => {
        const result = await readJsonResponse<{ validation: WorkspaceValidationResult }>(response);
        if (!cancelled && response.ok) {
          setState((current) => current === undefined ? current : { ...current, validation: result.validation });
        }
      }).catch((error: unknown) => {
        if (!cancelled) {
          const message = errorMessage(error);
          setState((current) => current === undefined ? current : { ...current, validation: { ok: false, errors: [{ path: "workspace", message }] } });
          setStatus(`Live validation failed: ${message}`);
        }
      });
    }, LIVE_VALIDATION_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [setState, setStatus, state?.workspace]);
}
