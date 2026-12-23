/** Coordinates workspace request epochs so stale responses cannot overwrite newer edits. */
export type WorkspaceRequest = { readonly revision: number; readonly selection: number; readonly intent: number };
export type ActivityRequest = { readonly intent: number };

/**
 * Tracks workspace revisions and intent tokens so stale responses cannot overwrite newer edits.
 * Exclusive operations intentionally block conflicting mutations until they finish.
 */
export class WorkspaceRequestGuard {
  private revisionValue = 0;
  private workspaceIntentValue = 0;
  private exclusiveMutationIntent: number | undefined;
  private buildActivityIntent = 0;
  private saving = false;
  private selectionValue: string | undefined;
  private selectionRevision = 0;

  get isSaving(): boolean { return this.saving; }
  get revision(): number { return this.revisionValue; }
  begin(): WorkspaceRequest { return { revision: this.revisionValue, selection: this.selectionRevision, intent: ++this.workspaceIntentValue }; }
  isCurrent(request: WorkspaceRequest): boolean { return this.revisionValue === request.revision && this.selectionRevision === request.selection && this.workspaceIntentValue === request.intent; }
  beginExclusiveMutation(): WorkspaceRequest | undefined {
    if (this.exclusiveMutationIntent !== undefined || this.saving) return undefined;
    const request = this.begin();
    this.exclusiveMutationIntent = request.intent;
    return request;
  }
  isExclusiveCurrent(request: WorkspaceRequest): boolean { return this.exclusiveMutationIntent === request.intent; }
  /** Whether the draft is still the one the request was started with. Selecting something else is not an edit. */
  isUnedited(request: WorkspaceRequest): boolean { return this.revisionValue === request.revision; }
  /** Only one save runs at a time: a second one would send the revision the first is about to replace. */
  beginSave(): boolean {
    if (this.saving) return false;
    this.saving = true;
    return true;
  }
  /** Results for the previous selection must not land on the new one, but selecting is not an edit of the draft. */
  synchronizeSelection(selection: string): void {
    if (this.selectionValue !== undefined && this.selectionValue !== selection) this.selectionRevision += 1;
    this.selectionValue = selection;
  }
  finishSave(): void { this.saving = false; }
  finishExclusiveMutation(request: WorkspaceRequest): void {
    if (this.isExclusiveCurrent(request)) this.exclusiveMutationIntent = undefined;
  }
  canEditWorkspace(): boolean { return this.exclusiveMutationIntent === undefined; }
  beginBuildActivity(request: WorkspaceRequest): ActivityRequest { this.buildActivityIntent = request.intent; return { intent: request.intent }; }
  finishBuildActivity(request: ActivityRequest): boolean { return request.intent === this.buildActivityIntent; }
  recordEdit(): boolean {
    if (!this.canEditWorkspace()) return false;
    this.revisionValue += 1;
    return true;
  }
}
