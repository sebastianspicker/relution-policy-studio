/** Converts key-validation responses into the editor's explicit authentication state. */
import type { AppState, JsonRecord, WorkspaceResponse } from "./editor-contracts.js";

export type KeyUpdateResponse = JsonRecord & {
  readonly keySet?: boolean;
  readonly validated?: boolean;
  readonly reason?: string;
};

type KeyState = Pick<AppState, "keySet" | "keyValidated"> & Pick<Partial<AppState>, "keyValidationReason">;

export function keyResponseState(response: KeyUpdateResponse): KeyState {
  const keyValidated = response.validated === true;
  const reason = typeof response.reason === "string" && response.reason.length > 0 ? response.reason : undefined;
  const base = { keySet: response.keySet === true, keyValidated };
  return keyValidated || reason === undefined ? base : { ...base, keyValidationReason: reason };
}

export function importedKeyState(response: Pick<WorkspaceResponse, "keySet">, current: KeyState): KeyState {
  if (response.keySet === true) {
    return { keySet: true, keyValidated: true };
  }
  const base = { keySet: current.keySet, keyValidated: current.keyValidated };
  return current.keyValidationReason === undefined ? base : { ...base, keyValidationReason: current.keyValidationReason };
}

export function keyStatusMessage(state: KeyState): string {
  if (!state.keySet) {
    return "No passphrase set";
  }
  if (state.keyValidated === true) {
    return "Passphrase validated";
  }
  return state.keyValidationReason === undefined ? "Passphrase set, not validated" : `Passphrase set, not validated: ${state.keyValidationReason}`;
}

export function keyBadgeState(state: Pick<AppState, "keySet" | "keyValidated">): { readonly label: string; readonly warn: boolean } {
  if (!state.keySet) {
    return { label: "No key", warn: true };
  }
  if (state.keyValidated === true) {
    return { label: "Passphrase validated", warn: false };
  }
  return { label: "Passphrase set, not validated", warn: true };
}

/** A build counts while nothing changed since: same revision, no unsaved edits, and a passphrase that opens the archive. */
export function isBuildCurrent(state: AppState, isDirty: boolean): boolean {
  return !isDirty && state.output_built_revision === state.revision && (!state.keySet || state.keyValidated);
}
