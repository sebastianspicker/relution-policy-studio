import {useState} from 'react';
import {Empty, Field, Icon} from './ui';
import {PageHeading} from './Shell';
import type {Project, ProjectSummary, Section} from './types';
/** The projects of this machine: the open one, the others, a new one and a recovery copy to restore. */
export function Overview({
  project,
  projects,
  openBlocked,
  open,
  create,
  restore,
  navigate,
}: {
  project?: Project;
  projects: ProjectSummary[];
  openBlocked: boolean;
  open: (id: string) => Promise<void>;
  create: (name: string, reference: boolean) => Promise<void>;
  restore: (file: File) => void;
  navigate: (s: Section) => void;
}) {
  const [name, setName] = useState('');
  const [reference, setReference] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openError, setOpenError] = useState('');
  return (
    <div className="worksheet overview">
      <PageHeading section="Overview" />
      <div className="worksheet-grid">
        <section>
          {project && (
            <section className="current-project" aria-labelledby="current-project-name">
              <p className="eyebrow">Open in this tab</p>
              <h2 id="current-project-name">{project.name}</h2>
              <dl className="ledger">
                <div>
                  <dt>Policy intents</dt>
                  <dd>{project.profile.intents.length}</dd>
                </div>
                <div>
                  <dt>Workspaces</dt>
                  <dd>{project.workspace_refs.length}</dd>
                </div>
                <div>
                  <dt>Evidence records</dt>
                  <dd>{project.evidence.length}</dd>
                </div>
                <div>
                  <dt>Revision</dt>
                  <dd>{project.revision}</dd>
                </div>
              </dl>
              <p className="authority-note">
                <span className="badge">Prepared only</span>
                Drafts can be saved unfinished. Planning and local checks do not authorize deployment.
              </p>
              <button className="primary" onClick={() => navigate('Scope')}>
                Continue at Scope
                <Icon name="arrow" size={18} />
              </button>
            </section>
          )}
          <section className="project-register" aria-labelledby="project-register">
            <h2 id="project-register">On this machine</h2>
            {projects.length ? (
              <table>
                <thead>
                  <tr>
                    <th scope="col">Project</th>
                    <th scope="col" className="numeric">
                      Revision
                    </th>
                    <th scope="col" className="numeric">
                      Workspaces
                    </th>
                    <th scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map(row => (
                    <tr key={row.id} className={row.id === project?.id ? 'selected' : ''}>
                      <td>
                        <strong className="register-name">{row.name}</strong>
                        <span className="identifier">{row.id}</span>
                      </td>
                      <td className="numeric">{row.revision ?? '—'}</td>
                      <td className="numeric">{row.workspace_count ?? '—'}</td>
                      <td className="register-action">
                        {row.id === project?.id ? (
                          <span className="badge">Open</span>
                        ) : (
                          <button
                            disabled={openBlocked}
                            aria-label={'Open ' + row.name}
                            onClick={() => {
                              setOpenError('');
                              void open(row.id)
                                .then(() => navigate('Scope'))
                                .catch(cause => setOpenError(String(cause)));
                            }}
                          >
                            Open
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty title="No projects yet">
                Create the first one from a blank profile or the institution reference.
              </Empty>
            )}
            {openBlocked && projects.length > 1 && (
              <p className="muted">Save the open project and any policy draft before switching.</p>
            )}
            {openError && (
              <p role="alert" className="inline-error">
                {openError}
              </p>
            )}
          </section>
        </section>
        <aside className="context-panel">
          <h2>New project</h2>
          <form
            className="create-form"
            onSubmit={e => {
              e.preventDefault();
              setBusy(true);
              setError('');
              void create(name, reference)
                .catch(e => setError(String(e)))
                .finally(() => setBusy(false));
            }}
          >
            <Field label="Project name">
              <input required maxLength={160} value={name} onChange={e => setName(e.target.value)} />
            </Field>
            <Field label="Starting data">
              <select value={String(reference)} onChange={e => setReference(e.target.value === 'true')}>
                <option value="false">Blank project</option>
                <option value="true">Institution reference</option>
              </select>
            </Field>
            <p className="muted">
              The reference is an editable example institution. Ambiguities carried over from legacy profiles stay open
              for review.
            </p>
            <button className="primary" disabled={busy || !name.trim()}>
              {busy ? 'Creating…' : 'Create project'}
            </button>
            {error && (
              <p role="alert" className="inline-error">
                {error}
              </p>
            )}
          </form>
          <section className="context-section">
            <h2>Recovery copy</h2>
            <Field label="Restore recovery copy">
              <input
                type="file"
                accept="application/json,.json"
                disabled={!project}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) restore(file);
                }}
              />
            </Field>
          </section>
        </aside>
      </div>
    </div>
  );
}
