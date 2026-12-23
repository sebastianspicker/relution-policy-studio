/** Extracts and packs directories for the command line without getting in the way of an editor that uses them. */
import { extractRexp, recoverExtraction } from "../archive/rexp-extraction.js";
import type { ExtractOptions, PackOptions } from "../archive/rexp-format.js";
import { packPlainDirectory, packWorkspace } from "../archive/rexp-packing.js";
import {
  captureWorkspaceStateArchiveSnapshot, EDITOR_STATE_ENTRIES, editorDraftCount, isEditorWorkspace, replaceEditorWorkspaceDirectory,
} from "../workspace-state/editor-port.js";

/** Returns how many Apple drafts of the previous workspace were removed; an archive does not contain them. */
export function extractArchiveToDirectory(file: string, directory: string, key: string, options: Omit<ExtractOptions, "discard">): number {
  // After a stopped extraction the previous workspace, its lock and its drafts are not in their place yet.
  recoverExtraction(directory);
  let drafts = 0;
  const extract = (): void => {
    drafts = editorDraftCount(directory);
    extractRexp(file, directory, key, { ...options, discard: EDITOR_STATE_ENTRIES });
  };
  if (isEditorWorkspace(directory)) replaceEditorWorkspaceDirectory(directory, extract);
  else extract();
  return drafts;
}

/** An editor may be saving the workspace, or was stopped in the middle: its snapshot is consistent, its files may not be. */
export function packDirectory(directory: string, file: string, key: string, options: PackOptions): void {
  if (isEditorWorkspace(directory)) {
    captureWorkspaceStateArchiveSnapshot(directory).pack((workspace) => packWorkspace(workspace, file, key, options));
  } else packPlainDirectory(directory, file, key, options);
}
