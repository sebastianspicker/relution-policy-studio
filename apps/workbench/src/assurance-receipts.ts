import {useEffect, useState} from 'react';
import {
  followDraft,
  followWorkspace,
  withApplied,
  type AppliedSelection,
  type HeldSelection,
  type ReceiptQueue,
} from './receipt-queue';
import type {EditorController, Project} from './types';

/** Receipts wait for the policy draft they describe; they survive navigation between screens. */
let pending: ReceiptQueue | undefined;

export function queueAssuranceReceipt(projectId: string, revision: string, selection: AppliedSelection) {
  pending = withApplied(pending, projectId, revision, selection);
}

/** The receipt of the selection applied last. Undo takes it back, and edits after that do not bring it back. */
export function useAppliedReceipt(workspace: AppliedSelection['after']) {
  const [applied, setApplied] = useState<HeldSelection>();
  const followed = applied && followWorkspace(applied, workspace);
  if (followed !== applied) setApplied(followed);
  const apply = (selection: AppliedSelection) => setApplied({...selection, held: true});
  return [followed?.held ? followed.receipt : undefined, apply] as const;
}

/** Records receipts once the draft is saved. */
export function usePendingAssuranceReceipt(
  c: EditorController | undefined,
  project: Project | undefined,
  update: (change: (project: Project) => Project) => void,
) {
  useEffect(() => {
    if (!pending || !c) return;
    const {projectId} = pending;
    const next = followDraft(pending, {
      workspace: c.state.workspace,
      revision: c.state.revision,
      isDirty: c.isDirty,
    });
    pending = next.queue;
    if (next.record.length === 0 || project?.id !== projectId) return;
    update(current => ({...current, assurance_reviews: [...(current.assurance_reviews ?? []), ...next.record]}));
  }, [c?.state.workspace, c?.isDirty, c?.state.revision]);
}
