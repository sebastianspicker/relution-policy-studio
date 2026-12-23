import type {AssuranceReviewReceipt} from 'rexp-studio/browser';
import type {EditorController} from './types';

type Workspace = EditorController['state']['workspace'];

/** An applied selection with the drafts before and after it. Undo and redo bring back exactly these objects. */
export interface AppliedSelection {
  receipt: AssuranceReviewReceipt;
  before: Workspace;
  after: Workspace;
}

export type HeldSelection = AppliedSelection & {held: boolean};

/** Undo past a selection lets go of it, redo takes it back; any other draft leaves it as it was. */
export function followWorkspace(entry: HeldSelection, workspace: Workspace): HeldSelection {
  const held = workspace === entry.after || (workspace !== entry.before && entry.held);
  return held === entry.held ? entry : {...entry, held};
}

export interface ReceiptQueue {
  projectId: string;
  /** The saved revision the draft is based on. */
  revision: string;
  /** A save took the selections along while the draft was edited further. */
  saved?: boolean;
  applied: HeldSelection[];
}

/** Several applies onto one draft are all recorded when that draft is saved. */
export function withApplied(
  queue: ReceiptQueue | undefined,
  projectId: string,
  revision: string,
  selection: AppliedSelection,
): ReceiptQueue {
  const same = queue?.projectId === projectId && queue.revision === revision ? queue : undefined;
  return {...same, projectId, revision, applied: [...(same?.applied ?? []), {...selection, held: true}]};
}

/**
 * Follows the draft. Once it is saved (a new revision without unsaved changes) the receipts of the selections it still
 * holds are to be recorded. An edit during the save leaves unsaved changes on a new revision; the receipts then wait.
 */
export function followDraft(
  queue: ReceiptQueue,
  draft: {workspace: Workspace; revision: string; isDirty: boolean},
): {queue?: ReceiptQueue; record: AssuranceReviewReceipt[]} {
  const applied = queue.applied.map(entry => followWorkspace(entry, draft.workspace));
  const saved = queue.saved === true || draft.revision !== queue.revision;
  if (draft.isDirty || !saved) return {queue: {...queue, revision: draft.revision, saved, applied}, record: []};
  return {record: applied.filter(entry => entry.held).map(entry => entry.receipt)};
}
