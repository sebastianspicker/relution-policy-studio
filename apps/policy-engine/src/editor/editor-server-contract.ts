/** Shared contracts for the editor HTTP runtime and its route handlers. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppleSchemaCatalog } from "../apple/apple-schema-types.js";
import type { EditorKeyValidationResponse } from "./editor-key-validation.js";
import type { EditorMutationQueues } from "./editor-mutation-routing.js";
import type { HttpServiceTransportOptions } from "../platform/network/http-service-transport.js";
import type { RelutionEditorRuntime } from "./integrations/relution/relution-editor-contract.js";
import type { RelutionTemplateBundle } from "../contracts/template.js";
import type { ZammadEditorRuntime } from "./integrations/zammad/zammad-editor-contract.js";
import type { EditorWorkspaceStateInput } from "../workspace-state/editor-port.js";
import type { CampusWeaveRuntime } from "./campusweave/runtime.js";
import type { CampusWeavePlannerOptions } from "../integrations/campusweave/planner-worker.js";

interface CampusWeaveServerOptions {
  readonly projectRoot: string;
  readonly planner: CampusWeavePlannerOptions;
}

export interface EditorServerOptions {
  workspace: string;
  key: string;
  out: string;
  allowLocalServiceHosts?: boolean;
  bundlePath?: string;
  /** Test and archival-review seam for an alternate assurance artifact root. */
  assuranceRootDir?: string;
  /** Optional alternate web build served by this same authenticated loopback host. */
  staticRoot?: string;
  /** Keeps the records of created tickets here instead of in the active workspace, so that switching workspaces cannot send one twice. */
  ticketStoreDir?: string;
  /** Enables revisioned projects and the bounded offline Python planner bridge. */
  campusweave?: CampusWeaveServerOptions;
  host?: string;
  port?: number;
  /** Test-only deterministic capability for browser harnesses; ordinary editor sessions generate one. */
  apiToken?: string;
  /** Programmatic transport seam for deterministic local tests. */
  serviceTransport?: HttpServiceTransportOptions;
}

export interface EditorServerHandle {
  /** Loopback origin for programmatic clients. API requests require apiToken. */
  url: string;
  /** Browser launch URL; the fragment is consumed into sessionStorage by the UI. */
  browserUrl: string;
  apiToken: string;
  /** Programmatic diagnostics; this is not exposed through the HTTP API. */
  pendingMutationCount: (domain: keyof EditorMutationQueues) => number;
  close: () => Promise<void>;
}

export interface EditorRuntimeState {
  key: string;
  keyValidation: EditorKeyValidationResponse;
  relution: RelutionEditorRuntime;
  zammad: ZammadEditorRuntime;
  networkApiToken: string;
  mutationQueues: EditorMutationQueues;
  campusweave?: CampusWeaveRuntime;
  /** The archive this process built last; a workspace outside a project has no stored build record. */
  lastBuild?: { readonly workspaceDir: string; readonly revision: string; readonly artifactDigest: string };
}

export interface EditorRequestContext {
  readonly options: EditorServerOptions;
  readonly bundle: RelutionTemplateBundle;
  readonly appleSchema: AppleSchemaCatalog;
  readonly runtimeState: EditorRuntimeState;
}

export function editorWorkspaceStateInput(context: EditorRequestContext): EditorWorkspaceStateInput {
  return { workspaceDir: editorWorkspacePath(context), appleSchemaRevision: context.appleSchema.source.revision };
}

export function editorWorkspacePath(context: EditorRequestContext): string {
  return context.runtimeState.campusweave?.activeWorkspaceDir ?? context.options.workspace;
}

/** Every workspace of the studio: the scratch workspace and those attached to a project. */
export function studioWorkspacePaths(context: EditorRequestContext): string[] {
  const store = context.runtimeState.campusweave?.store;
  const attached = store?.list().flatMap((project) => store.get(project.id).workspace_refs.map((ref) => store.workspacePath(ref.id))) ?? [];
  return [context.options.workspace, ...attached];
}

export type EditorApiHandler = (
  url: URL,
  request: IncomingMessage,
  response: ServerResponse,
  context: EditorRequestContext,
) => boolean | Promise<boolean>;

export async function runEditorApiHandlers(
  handlers: readonly EditorApiHandler[],
  url: URL,
  request: IncomingMessage,
  response: ServerResponse,
  context: EditorRequestContext,
): Promise<boolean> {
  for (const handler of handlers) {
    if (await handler(url, request, response, context)) return true;
  }
  return false;
}
