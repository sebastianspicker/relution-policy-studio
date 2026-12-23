import type {Project} from './types';

/** The project to show after a save: the saved one, or the newer edits on top of it. Workspaces and operations belong to the host. */
export function projectAfterSave(shown: Project, sent: Project, saved: Project): Project {
  if (shown === sent) return saved;
  const {revision, workspace_refs, operations} = saved;
  return {...shown, revision, workspace_refs, operations};
}
