import type {Profile, Project, ProjectSummary} from './types';
import {projectAfterSave} from './project-save';

export interface ProjectState {
  project: Project | undefined;
  projects: ProjectSummary[];
  status: string;
  loadError: string;
  saveError: string;
  conflicted: boolean;
  loading: boolean;
}

/** What the store needs from outside; tests replace it. */
export interface ProjectHost {
  request<T>(url: string, body?: unknown): Promise<T>;
  /** The profile a new project starts with. */
  profile(name: string, reference: boolean): Promise<Profile>;
  confirm(question: string): boolean;
  remembered(): string | null;
  remember(id: string): void;
}

const projectUrl = (id: string) => '/api/campusweave/project?id=' + encodeURIComponent(id);
const isConflict = (cause: unknown) => (cause as {status?: number} | undefined)?.status === 409;

/** The open project. Autosave and explicit workflow saves share one revision-checked queue. */
export class ProjectStore {
  private state: ProjectState = {
    project: undefined,
    projects: [],
    status: 'Loading projects…',
    loadError: '',
    saveError: '',
    conflicted: false,
    loading: true,
  };
  private readonly listeners = new Set<() => void>();
  private persisted: Project | undefined;
  private pending: Promise<void> | undefined;
  private blocked = false;
  private failing = false;
  /** Counts opened and created projects, so that only the last request of several takes effect. */
  private turn = 0;

  constructor(private readonly host: ProjectHost) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly getState = () => this.state;

  private set(patch: Partial<ProjectState>) {
    this.state = {...this.state, ...patch};
    for (const listener of this.listeners) listener();
  }

  get unsaved() {
    return this.state.project !== this.persisted;
  }
  /** False while a failed save waits for a decision or a retry. */
  get autosaves() {
    return this.unsaved && !this.blocked;
  }

  readonly setLoadError = (loadError: string) => this.set({loadError});

  private accept(project: Project) {
    this.persisted = project;
    this.blocked = false;
    this.failing = false;
    this.set({project, loadError: '', saveError: '', conflicted: false, status: 'Saved locally'});
    this.host.remember(project.id);
  }

  readonly refresh = async () => {
    const result = await this.host.request<{projects: ProjectSummary[]} | ProjectSummary[]>(
      '/api/campusweave/projects',
    );
    this.set({projects: Array.isArray(result) ? result : result.projects});
  };

  /** Loads the project list and the project this tab had open. */
  readonly start = async () => {
    try {
      await this.refresh();
      const id = this.host.remembered();
      if (id) await this.open(id);
      else this.set({status: 'Choose a project'});
    } catch (cause) {
      this.set({loadError: String(cause)});
    } finally {
      this.set({loading: false});
    }
  };

  /** Loads another project; edits made in the open one meanwhile are never replaced. */
  private async replace(load: () => Promise<Project>, refusal: string) {
    const turn = ++this.turn;
    const check = () => {
      if (this.pending || this.unsaved) throw new Error(refusal);
    };
    check();
    const project = await load();
    if (turn !== this.turn) return;
    check();
    this.accept(project);
  }

  readonly open = (id: string) =>
    this.replace(
      async () => (await this.host.request<{project: Project}>(projectUrl(id))).project,
      'Save or export your unsaved project before switching.',
    );

  readonly create = async (name: string, reference: boolean) => {
    let created = false;
    try {
      await this.replace(async () => {
        const profile = {...(await this.host.profile(name, reference)), name};
        const {project} = await this.host.request<{project: Project}>('/api/campusweave/projects', {name, profile});
        created = true;
        return project;
      }, 'Wait for the current project to save before creating another.');
    } catch (cause) {
      if (!created) throw cause;
      await this.refresh();
      throw new Error(
        `“${name}” was created, but not opened: the open project was changed meanwhile. Open it from the project list.`,
        {cause},
      );
    }
    await this.refresh();
  };

  readonly flush = async (): Promise<Project | undefined> => {
    while (this.pending) await this.pending;
    if (this.blocked)
      throw new Error('The project save failed. Resolve the reported error and retry before continuing.');
    const sent = this.state.project;
    if (!sent || !this.unsaved) return sent;
    this.set({status: 'Saving…'});
    this.pending = this.save(sent);
    await this.pending;
    return this.unsaved ? this.flush() : this.state.project;
  };

  private async save(sent: Project) {
    try {
      const {project} = await this.host.request<{project: Project}>('/api/campusweave/project', {
        project: sent,
        expectedRevision: this.persisted?.revision,
      });
      this.adopt(project, sent);
    } catch (cause) {
      this.blocked = true;
      this.failing = true;
      this.set({
        saveError: String(cause),
        status: 'Save failed · changes kept in this tab',
        ...(isConflict(cause) ? {conflicted: true} : {}),
      });
      throw cause;
    } finally {
      this.pending = undefined;
    }
  }

  /** Takes over what the host saved. Edits made meanwhile stay and are saved next. */
  private adopt(saved: Project, sent: Project) {
    const project = projectAfterSave(this.state.project!, sent, saved);
    this.persisted = saved;
    this.failing = false;
    this.set({
      project,
      projects: this.state.projects.map(row =>
        row.id === saved.id ? {...row, name: saved.name, revision: saved.revision} : row,
      ),
      status: project === saved ? 'Saved locally' : 'Unsaved changes',
      saveError: '',
    });
  }

  /** Runs a change the host makes to the saved project; autosave waits for it instead of running into its new revision. */
  readonly exclusive = async <T extends {project: Project}>(change: (saved: Project) => Promise<T>): Promise<T> => {
    const saved = await this.flush();
    if (!saved) throw new Error('Open a project first.');
    // Another save may have started in between; the queue holds one at a time.
    if (this.pending) return this.exclusive(change);
    const work = (async () => {
      await Promise.resolve();
      try {
        const result = await change(saved);
        this.adopt(result.project, saved);
        return result;
      } finally {
        this.pending = undefined;
      }
    })();
    // Saves that wait for this change go on whether it worked or not.
    this.pending = work.then(
      () => undefined,
      () => undefined,
    );
    return work;
  };

  /** Changes the project it was made for. Work that finishes after another project was opened is refused, not misplaced. */
  readonly update = (projectId: string, change: (project: Project) => Project) => {
    const {project} = this.state;
    if (project?.id !== projectId) {
      const loadError = 'Another project was opened before this change was finished, so it was not saved.';
      this.set({loadError});
      throw new Error(loadError);
    }
    const next = change(project);
    if (next === project) return;
    // A new edit after a non-conflict failure retries autosave; the status stays failed until a save succeeds.
    this.blocked = this.state.conflicted;
    this.set({project: next, ...(this.failing ? {} : {status: 'Unsaved changes'})});
  };

  readonly latestSaved = async () =>
    (await this.host.request<{project: Project}>(projectUrl(this.persisted!.id))).project;

  /** Adopts the saved project after a server-side change (such as a failed workspace creation) when nothing is unsaved. */
  readonly refreshSaved = async () => {
    if (!this.persisted || this.pending || this.unsaved) return;
    const latest = await this.latestSaved();
    if (latest.id === this.persisted.id && !this.pending && !this.unsaved) this.accept(latest);
  };

  /** A save still in flight would overwrite the state the conflict actions set, so let it finish first. */
  private async settled() {
    while (this.pending) await this.pending.catch(() => {});
  }

  readonly discardAndLoadLatest = async () => {
    if (!this.host.confirm('Discard the unsaved changes in this tab and load the latest saved project?')) return;
    await this.settled();
    this.accept(await this.latestSaved());
  };

  readonly keepOnTopOfLatest = async () => {
    if (
      !this.host.confirm(
        "Replace the latest saved version with this tab's project? Other saved changes are overwritten.",
      )
    )
      return;
    await this.settled();
    const latest = await this.latestSaved();
    this.persisted = latest;
    this.blocked = false;
    this.set({project: {...this.state.project!, revision: latest.revision}, conflicted: false, saveError: ''});
  };

  readonly restore = async (file: Blob) => {
    const saved = JSON.parse(await file.text()) as Project;
    const base = this.persisted;
    if (!base || saved?.id !== base.id)
      throw new Error('This recovery copy belongs to a different project than the one open.');
    const lists = ['mappings', 'evidence', 'workspace_refs', 'operations'] as const;
    if (typeof saved.profile !== 'object' || saved.profile === null || !lists.every(key => Array.isArray(saved[key])))
      throw new Error('This file is not a project recovery copy.');
    if (!this.host.confirm('Replace the project in this tab with the recovery copy?')) return;
    // Workspace attachments and operations belong to the host; keep its current ones.
    const {revision, workspace_refs, operations} = base;
    this.update(base.id, () => ({...saved, revision, workspace_refs, operations}));
  };

  readonly retry = () => {
    if (this.state.conflicted) return;
    this.blocked = false;
    void this.flush().catch(() => {});
  };
}
