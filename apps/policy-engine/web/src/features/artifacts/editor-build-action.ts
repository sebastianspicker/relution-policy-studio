/** Builds the archive while preserving request activity ownership. */
import { reportEditorActionFailure } from "../../shared/editor-action-failure.js";
import { postJson } from "../../shared/editor-api-client.js";
import { asRecord, isEditorSidecarState, readJsonResponse } from "../../shared/editor-record-utils.js";
import type { ImportBuildActionInput } from "../../shared/editor-import-build-contract.js";
import type { WorkspaceRequest } from "../../shared/editor-workspace-request-guard.js";
import type { JsonRecord } from "../../shared/editor-contracts.js";

function isSuccessfulBuild(response: Response, verification: JsonRecord | undefined): boolean {
  return response.ok && verification?.ok === true;
}

function applySuccessfulBuild(input: ImportBuildActionInput, result: JsonRecord, unedited: boolean): void {
  input.setState((current) => current === undefined ? current : {
    ...current,
    outputFile: typeof result.outputFile === "string" ? result.outputFile : current.outputFile,
    sidecar: isEditorSidecarState(result.sidecar) ? result.sidecar : current.sidecar,
    keyValidated: true,
    output_built_revision: String(result.revision),
    output_artifact_digest: String(result.artifact_digest),
  });
  input.setActionSuccessStatus(`Built ${String(result.outputFile)}${unedited ? "" : " from the last saved state, without newer changes"}`);
}

function validationErrorSummary(validation: JsonRecord | undefined): string | undefined {
  const errors = Array.isArray(validation?.errors) ? validation.errors.map((entry) => asRecord(entry)) : [];
  if (errors.length === 0) return undefined;
  const shown = errors.slice(0, 3).map((error) => `${String(error?.path ?? "workspace")}: ${String(error?.message ?? "invalid")}`);
  const more = errors.length > shown.length ? `; and ${String(errors.length - shown.length)} more` : "";
  return `${String(errors.length)} validation error${errors.length === 1 ? "" : "s"}: ${shown.join("; ")}${more}`;
}

function buildFailureStatus(verification: JsonRecord | undefined, result: JsonRecord): string {
  if (verification !== undefined && verification.ok !== true) return "Build verification failed";
  const reason = typeof result.error === "string" ? result.error : validationErrorSummary(asRecord(result.validation));
  return `Build blocked: ${reason ?? JSON.stringify(result)}`;
}

function applyCurrentBuildResponse(input: ImportBuildActionInput, request: WorkspaceRequest, response: Response, result: JsonRecord): void {
  const verification = asRecord(result.verification);
  if (isSuccessfulBuild(response, verification)) {
    applySuccessfulBuild(input, result, input.requestGuard.isUnedited(request));
    return;
  }
  input.setActionErrorStatus(buildFailureStatus(verification, result));
}

export async function buildArchive(input: ImportBuildActionInput): Promise<void> {
  if (!input.requestGuard.canEditWorkspace()) {
    input.setActionErrorStatus("A server workspace mutation is in progress");
    return;
  }
  const request = input.requestGuard.begin();
  const activity = input.requestGuard.beginBuildActivity(request);
  input.setIsBuildLoading(true);
  try {
    const saved = input.isDirty ? await input.persistWorkspace(input.currentState.workspace, request) : input.currentState;
    const response = await postJson("/api/build", { expectedRevision: saved.revision });
    const result = await readJsonResponse<JsonRecord>(response);
    applyCurrentBuildResponse(input, request, response, result);
  } catch (error) {
    reportEditorActionFailure(input, "Build failed", error);
  } finally {
    if (input.requestGuard.finishBuildActivity(activity)) input.setIsBuildLoading(false);
  }
}
