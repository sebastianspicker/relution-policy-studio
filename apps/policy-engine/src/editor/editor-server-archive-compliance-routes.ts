/** Handles archive creation and compliance evaluation editor endpoints. */
import { InexactNumberError } from "../platform/serialization/exact-json.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  applyCompliance,
  buildVerifiedArchive,
  checkCompliance,
  ImportedWorkspaceInvalidError,
} from "../application/editor-archive-compliance.js";
import { loadComplianceArtifacts } from "../assurance/compliance-artifacts.js";
import { sendJson } from "./editor-routes-utils.js";
import { captureEditorArchiveSnapshot, loadEditorWorkspaceState, mutateEditorWorkspaceState, WorkspaceStateBusyError, WorkspaceStateRevisionConflictError } from "../workspace-state/editor-port.js";
import type { EditorSidecarState } from "../workspace-state/sidecar-types.js";
import { buildVerifiedEditorArchive } from "./editor-build-publish.js";
import { validateWorkspace } from "../workspace/workspace-validation.js";
import { importEditorArchive } from "./editor-archive-import.js";
import { optionalString, requireString } from "./editor-api-request-input.js";
import { parseComplianceTargetBody, parseExpectedRevisionBody, parseRecommendationSourceBody, parseRecommendationSourcesBody, type ComplianceTargetBody } from "./editor-domain-request-input.js";
import { badRequest, HttpError, type JsonRecord } from "./editor-http-error.js";
import { readJsonBody } from "./editor-json-body.js";
import { editorWorkspacePath, editorWorkspaceStateInput, type EditorRequestContext } from "./editor-server-contract.js";
import { createHash } from "node:crypto";
import { readOutputFileNoFollow } from "./editor-static-assets.js";
import { newArchiveKeyProblem } from "../archive/rexp-key-policy.js";
import { RexpArchiveTooLargeError } from "../archive/rexp-packing.js";
import { campusWeaveAssuranceDigest } from "./campusweave/assurance-state.js";
import { loadAssuranceCatalog } from "../assurance/assurance-catalog-loader.js";
import { parseAssuranceApplicabilityContext } from "../assurance/assurance-selection-request.js";

const IMPORT_JSON_BODY_LIMIT_BYTES = 64 * 1024 * 1024;

export async function handleComplianceApiRequest(
  url: URL, request: IncomingMessage, response: ServerResponse, context: EditorRequestContext,
): Promise<boolean> {
  if (url.pathname === "/api/compliance/check" && request.method === "POST") {
    const body = await readJsonBody(request);
    const target = parseComplianceTargetBody(body);
    const sources = parseRecommendationSourcesBody(body);
    const expectedRevision = parseExpectedRevisionBody(body);
    const current = loadEditorWorkspaceState(editorWorkspaceStateInput(context), expectedRevision);
    const dependencies = loadedComplianceDependencies(context, sources, body);
    const selection = resolveComplianceSelection(current.workspace, target);
    sendJson(response, 200, {
      report: { ...orClientInputError(() => checkCompliance({ workspace: current.workspace, selection, sources }, dependencies)),
        assuranceDigest: campusWeaveAssuranceDigest(context) ?? null },
      revision: current.revision,
    });
    return true;
  }
  if (url.pathname !== "/api/compliance/apply" || request.method !== "POST") return false;
  const body = await readJsonBody(request);
  let input: ReturnType<typeof parseComplianceApplicationInput>;
  try { input = parseComplianceApplicationInput(body); }
  catch (error) { throw clientInputError(error); }
  const dependencies = loadedComplianceDependencies(context, input.sources, body);
  let result: ReturnType<typeof applyCompliance> | undefined;
  const persisted = mutateEditorWorkspaceState(
    editorWorkspaceStateInput(context),
    (workspace) => {
      const selection = resolveComplianceSelection(workspace, input.target);
      result = orClientInputError(() => applyCompliance({ ...input, workspace, selection }, dependencies));
      return result.workspace;
    },
    input.expectedRevision,
  );
  sendJson(response, 200, { ...persisted, validation: validateWorkspace(persisted.workspace, context.bundle),
    report: { ...result!.report, assuranceDigest: campusWeaveAssuranceDigest(context) ?? null } });
  return true;
}

export async function handleArchiveApiRequest(
  url: URL, request: IncomingMessage, response: ServerResponse, context: EditorRequestContext,
): Promise<boolean> {
  if (url.pathname === "/api/import" && request.method === "POST") {
    await handleArchiveImportRequest(request, response, context);
    return true;
  }
  if (url.pathname === "/api/build" && request.method === "POST") {
    handleArchiveBuildRequest(parseExpectedRevisionBody(await readJsonBody(request)), response, context);
    return true;
  }
  return false;
}

async function handleArchiveImportRequest(
  request: IncomingMessage, response: ServerResponse, context: EditorRequestContext,
): Promise<void> {
  const { runtimeState } = context;
  const body = await readJsonBody(request, IMPORT_JSON_BODY_LIMIT_BYTES);
  const expectedRevision = parseExpectedRevisionBody(body);
  const importKey = optionalString(body, "key") ?? runtimeState.key;
  if (importKey.length === 0) throw badRequest("Import requires an archive passphrase");
  const archive = Buffer.from(requireString(body, "dataBase64"), "base64");
  let result: ReturnType<typeof importEditorArchive>;
  try {
    result = importEditorArchive({
      archive,
      key: importKey,
      workspaceDir: editorWorkspacePath(context),
      bundle: context.bundle,
      appleSchemaRevision: context.appleSchema.source.revision,
      expectedRevision,
    });
  } catch (error) {
    // Conflicts, a busy lock and file-system failures keep their own status; anything else is the archive's fault.
    if (error instanceof HttpError || error instanceof WorkspaceStateRevisionConflictError
      || error instanceof WorkspaceStateBusyError || (error instanceof Error && "syscall" in error)) throw error;
    // The passphrase was right in these two cases, so the message names what is in the archive.
    if (error instanceof ImportedWorkspaceInvalidError || (error instanceof Error && error.cause instanceof InexactNumberError)) throw badRequest(error.message);
    throw badRequest("The archive could not be imported. Check the passphrase and that the file is an unmodified .rexp export.");
  }
  runtimeState.key = result.key;
  runtimeState.keyValidation = { keySet: true, validated: true };
  sendJson(response, 200, { ...result, keySet: true });
}

/** Packs exactly the revision the client shows; a workspace saved elsewhere meanwhile is a conflict. */
function handleArchiveBuildRequest(expectedRevision: string, response: ServerResponse, context: EditorRequestContext): void {
  const { runtimeState } = context;
  if (runtimeState.key.length === 0) {
    sendJson(response, 400, { error: "Build requires an archive passphrase. Enter one in Settings and click Set passphrase." });
    return;
  }
  const keyProblem = newArchiveKeyProblem(runtimeState.key);
  if (keyProblem !== undefined) {
    sendJson(response, 400, { error: `${keyProblem} Enter a different passphrase in Settings.` });
    return;
  }
  let result: ReturnType<typeof buildVerifiedArchive<EditorSidecarState>>;
  try {
    result = buildVerifiedArchive(runtimeState.key, {
      bundle: context.bundle,
      archive: {
        captureSnapshot: () => {
          const snapshot = captureEditorArchiveSnapshot(
            editorWorkspaceStateInput(context),
            (key, workspace) => buildVerifiedEditorArchive({ workspace, output: context.options.out, key }),
          );
          if (snapshot.revision !== expectedRevision) throw new WorkspaceStateRevisionConflictError(expectedRevision, snapshot.revision);
          return snapshot;
        },
      },
    });
  } catch (error) {
    if (error instanceof WorkspaceStateRevisionConflictError) throw error;
    if (error instanceof RexpArchiveTooLargeError) throw badRequest(error.message);
    console.error("[editor archive build error]", error);
    throw badRequest("Archive build failed");
  }
  if (result.kind === "validation-failed") {
    sendJson(response, 400, { validation: result.validation, ...(result.constraintsRemoved.length === 0 ? {} : { constraintsRemoved: result.constraintsRemoved }) });
    return;
  }
  if (result.kind === "verification-failed") {
    sendArchiveBuildVerificationFailure(response, result);
    return;
  }
  runtimeState.keyValidation = { keySet: true, validated: true };
  const artifactDigest = createHash("sha256").update(readOutputFileNoFollow(context.options.out)).digest("hex");
  runtimeState.lastBuild = { workspaceDir: editorWorkspacePath(context), revision: expectedRevision, artifactDigest };
  const assuranceDigest = campusWeaveAssuranceDigest(context);
  if (runtimeState.campusweave?.activeWorkspaceId !== undefined) {
    runtimeState.campusweave.store.recordArtifact({
      workspaceId: runtimeState.campusweave.activeWorkspaceId,
      policyRevision: expectedRevision,
      artifactDigest,
      catalogDigest: runtimeState.campusweave.catalogDigest,
      ...(assuranceDigest === undefined ? {} : { assuranceDigest }),
      builtAt: new Date().toISOString(),
    });
  }
  sendJson(response, 200, {
    validation: result.validation,
    verification: result.verification,
    outputFile: context.options.out,
    sidecar: result.sidecar,
    revision: expectedRevision,
    artifact_digest: artifactDigest,
    assurance_digest: assuranceDigest ?? null,
    ...(result.constraintsRemoved.length === 0 ? {} : { constraintsRemoved: result.constraintsRemoved }),
  });
}

function sendArchiveBuildVerificationFailure(
  response: ServerResponse,
  result: Extract<ReturnType<typeof buildVerifiedArchive<EditorSidecarState>>, { readonly kind: "verification-failed" }>,
): void {
  const failedEntryCount = result.verification.checkedEntries.filter((entry) => entry.hashStatus !== "match").length;
  sendJson(response, 500, { error: `Build verification failed for ${failedEntryCount} archive entr${failedEntryCount === 1 ? "y" : "ies"}`, validation: result.validation, verification: result.verification, failedEntryCount, ...(result.constraintsRemoved.length === 0 ? {} : { constraintsRemoved: result.constraintsRemoved }) });
}

function parseComplianceApplicationInput(body: JsonRecord) {
  const target = parseComplianceTargetBody(body);
  const source = parseRecommendationSourceBody(body);
  const sources = [...new Set([...parseRecommendationSourcesBody(body), source])];
  return {
    expectedRevision: parseExpectedRevisionBody(body), target, sources, source,
    recommendationId: requireString(body, "recommendationId"), remediationId: requireString(body, "remediationId"),
  };
}

function complianceDependencies(context: EditorRequestContext) {
  return {
    bundle: context.bundle,
    appleSchema: context.appleSchema,
    catalogs: { load: (sources: Parameters<typeof loadComplianceArtifacts>[0]) => loadComplianceArtifacts(sources) },
  };
}

function loadedComplianceDependencies(context: EditorRequestContext, sources: readonly Parameters<typeof loadComplianceArtifacts>[0][number][], body: JsonRecord) {
  const catalogs = loadComplianceArtifacts([...sources]);
  const catalog = loadAssuranceCatalog(context.options.assuranceRootDir === undefined ? {} : { rootDir: context.options.assuranceRootDir });
  let applicability;
  try { applicability = parseAssuranceApplicabilityContext(body.applicability ?? {}); }
  catch (error) { throw clientInputError(error); }
  return { ...complianceDependencies(context), catalogs: { load: () => catalogs },
    ...(catalog.status !== "available" ? {} : { assurance: { catalog, applicability } }) };
}

function resolveComplianceSelection(workspace: { readonly policies: readonly { readonly path: string }[] }, target: ComplianceTargetBody) {
  const policyIndex = workspace.policies.findIndex((policy) => policy.path === target.policyPath);
  if (policyIndex < 0) throw badRequest(`Policy not found in workspace: ${target.policyPath}`);
  return { policyIndex, versionIndex: target.versionIndex };
}
/** Runs a pure evaluation whose only failures are a target, recommendation or remediation that does not fit. */
function orClientInputError<T>(evaluate: () => T): T {
  try { return evaluate(); } catch (error) { throw error instanceof TypeError ? error : clientInputError(error); }
}

function clientInputError(error: unknown): HttpError { return error instanceof HttpError ? error : badRequest(error instanceof Error ? error.message : String(error)); }
