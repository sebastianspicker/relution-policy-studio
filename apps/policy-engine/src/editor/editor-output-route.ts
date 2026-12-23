/** Serves generated editor output through a constrained API route. */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { sendJson } from "./editor-routes-utils.js";
import { editorWorkspacePath, type EditorRequestContext } from "./editor-server-contract.js";
import { outputFileName, readOutputFileNoFollow } from "./editor-static-assets.js";

export function handleOutputApiRequest(
  url: URL,
  _request: IncomingMessage,
  response: ServerResponse,
  context: EditorRequestContext,
): boolean {
  if (url.pathname !== "/api/output") return false;
  const revision = url.searchParams.get("revision");
  if (revision !== null && revision !== currentOutputBuild(context)?.revision) {
    sendJson(response, 409, { error: "The archive on disk was not built from the workspace shown here. Build it again before downloading." });
    return true;
  }
  let output: Buffer;
  try {
    output = readOutputFileNoFollow(context.options.out);
  } catch (error) {
    if (!isMissingOutput(error)) throw error;
    sendJson(response, 404, { error: "No built .rexp output is available yet" });
    return true;
  }
  response.writeHead(200, {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${outputFileName(context.options.out)}"`,
    "content-length": String(output.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(output);
  return true;
}

function isMissingOutput(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

let outputDigestCache: { readonly path: string; readonly size: number; readonly mtimeMs: number; readonly digest: string } | undefined;

/** The build of the active workspace that the output archive still is. An archive the set passphrase cannot open is none. */
export function currentOutputBuild(context: EditorRequestContext): { readonly revision: string; readonly artifactDigest: string } | undefined {
  const { key, keyValidation, lastBuild } = context.runtimeState;
  if (key.length > 0 && !keyValidation.validated) return undefined;
  try {
    const build = recordedBuild(context) ?? (lastBuild?.workspaceDir === editorWorkspacePath(context) ? lastBuild : undefined);
    return build !== undefined && outputDigest(context.options.out) === build.artifactDigest ? build : undefined;
  } catch (error) {
    // State must stay loadable; a missing output or unreadable record just means "no current build".
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("[editor state] build record unavailable:", error);
    return undefined;
  }
}

function recordedBuild(context: EditorRequestContext): { readonly revision: string; readonly artifactDigest: string } | undefined {
  const runtime = context.runtimeState.campusweave;
  const record = runtime?.activeWorkspaceId === undefined ? undefined : runtime.store.artifact(runtime.activeWorkspaceId);
  return record === undefined ? undefined : { revision: record.policyRevision, artifactDigest: record.artifactDigest };
}

/** Hashes the output archive only when its size or modification time changed. */
function outputDigest(path: string): string {
  const { size, mtimeMs } = statSync(path);
  if (outputDigestCache?.path === path && outputDigestCache.size === size && outputDigestCache.mtimeMs === mtimeMs) return outputDigestCache.digest;
  const digest = createHash("sha256").update(readOutputFileNoFollow(path)).digest("hex");
  outputDigestCache = { path, size, mtimeMs, digest };
  return digest;
}
