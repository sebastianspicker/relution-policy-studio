import {Activity, useEffect, useRef, useState} from 'react';
import {useEditorController} from 'rexp-studio/ui';
import {useProject} from './useProject';
import {sections, steps, stepLabels, type Project, type Section} from './types';
import {Alert, Empty, Icon} from './ui';
import {Institution, IntentScreen, Overview} from './Planning';
import {ProfileTools} from './ProfileTools';
import {Policies} from './Policies';
import {Archives} from './Artifacts';
import {Evidence, Review} from './Evidence';
import {DeviceAssessment, Settings} from './Expert';
import {Scope} from './Scope';
import {ReviewChanges} from './ReviewChanges';
import {SaveMap} from './SaveMap';
import {ArtifactFlow} from './ArtifactFlow';
import {download} from './api';
import {usePendingAssuranceReceipt} from './assurance-receipts';
import {Wizard} from './Wizard';
import {mayLeaveAnswer} from './unsaved-answers';
const descriptions: Partial<Record<Section, string>> = {
  Wizard:
    'Choose devices, answer the questions of one mode, build one archive per device kind and read the score of the built files.',
  Institution:
    'Organizations, locations, cohorts and blueprints that scope can refer to. Identifiers stay stable when names change.',
  Intent: 'The outcomes policy has to achieve, recorded before any setting is chosen.',
  Policies: 'Author configurations in a policy workspace, validate them and build the archive.',
  Evidence: 'Attach archive and file hashes to the intent they support.',
  Review: 'What is built, what is evidenced and what is still open, exported as one review package.',
  Archives: 'Inspect, import and build authenticated .rexp archives. Editor sidecar artifacts stay separate.',
  Settings: 'Theme, archive passphrase and read-only service sessions for this machine.',
};
function initialSection(): Section {
  const value = new URLSearchParams(location.search).get('view');
  return [...sections, ...steps].includes(value as Section) ? (value as Section) : 'Overview';
}
export default function App() {
  const editor = useEditorController();
  const p = useProject();
  const [section, setSection] = useState<Section>(initialSection);
  const [scopeDirty, setScopeDirty] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('campusweave:theme') ?? 'light');
  const tools = useRef<HTMLDetailsElement>(null);
  const main = useRef<HTMLElement>(null);
  const c = editor.kind === 'ready' ? editor.controller : undefined;
  const {store} = p;
  const projectId = p.project?.id;
  // Screens change the project they were drawn for; the store refuses work that finishes after another one was opened.
  const update = (change: (project: Project) => Project) => {
    if (projectId) store.update(projectId, change);
  };
  usePendingAssuranceReceipt(c, p.project, update);
  function attempt(action: () => Promise<unknown>) {
    store.setLoadError('');
    void action().catch(cause => store.setLoadError(String(cause)));
  }
  const guided = steps.includes(section);
  function navigate(next: Section) {
    if (next !== section && !mayLeaveAnswer()) return;
    setSection(next);
    if (tools.current) tools.current.open = false;
    const url = new URL(location.href);
    url.searchParams.set('view', next);
    history.pushState(null, '', url);
    requestAnimationFrame(() => {
      const heading = [...(main.current?.querySelectorAll<HTMLHeadingElement>('h1') ?? [])].find(
        node => node.getClientRects().length > 0,
      );
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({preventScroll: true});
      }
      window.scrollTo({top: 0});
    });
  }
  function reloadWorkspace(view: Section = 'Changes') {
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    history.replaceState(null, '', url);
    location.reload();
  }
  useEffect(() => {
    const handler = () => setSection(initialSection());
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    apply();
    localStorage.setItem('campusweave:theme', theme);
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (scopeDirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [scopeDirty]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && tools.current?.open) {
        tools.current.open = false;
        tools.current.querySelector('summary')?.focus();
      }
    };
    const outside = (event: PointerEvent) => {
      if (tools.current?.open && !tools.current.contains(event.target as Node)) tools.current.open = false;
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, []);
  const saveText = scopeDirty
    ? 'Scope draft not saved'
    : c?.isDirty
      ? 'Policy draft not saved'
      : p.project
        ? p.status
        : 'No project open';
  const saveState =
    scopeDirty || c?.isDirty || p.status === 'Unsaved changes' || p.status === 'Saving…'
      ? 'pending'
      : p.saveError
        ? 'failed'
        : p.project && p.status === 'Saved locally'
          ? 'saved'
          : 'idle';
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="masthead">
        <button className="wordmark" onClick={() => navigate('Overview')} aria-label="Relution Policy Studio projects">
          <span className="wordmark-kicker">Relution</span> <span className="wordmark-name">Policy Studio</span>
        </button>
        <div className="project-breadcrumb">
          <button onClick={() => navigate('Overview')}>Projects</button>
          <span aria-hidden="true">/</span>
          <strong>{p.project?.name ?? 'No project open'}</strong>
        </div>
        <details className="project-tools" ref={tools}>
          <summary>
            Project tools
            <Icon name="menu" size={17} />
          </summary>
          <div className="tools-panel">
            <label className="field">
              <span>Open project</span>
              <select
                disabled={scopeDirty || c?.isDirty || (p.status !== 'Saved locally' && !!p.project)}
                value={p.project?.id ?? ''}
                onChange={event => {
                  const id = event.target.value;
                  if (id) attempt(() => store.open(id).then(() => navigate('Scope')));
                }}
              >
                <option value="">Choose a project</option>
                {p.projects.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Restore recovery copy</span>
              <input
                type="file"
                accept="application/json,.json"
                disabled={!p.project}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) attempt(() => store.restore(file));
                }}
              />
            </label>
            <nav aria-label="Project tools">
              {sections.map(item => (
                <button key={item} aria-current={section === item ? 'page' : undefined} onClick={() => navigate(item)}>
                  <Icon name={item} size={18} />
                  {item === 'Review'
                    ? 'Review package'
                    : item === 'Overview'
                      ? 'Projects'
                      : item === 'Policies'
                        ? 'Policy tools'
                        : item}
                </button>
              ))}
            </nav>
          </div>
        </details>
      </header>
      <div className="sheet-bar">
        <nav aria-label="Policy preparation">
          <ol>
            {steps.map((item, index) => (
              <li key={item}>
                <button
                  disabled={!p.project}
                  onClick={() => navigate(item)}
                  aria-current={section === item ? 'step' : undefined}
                >
                  <span className="sheet-no">
                    <span className="sheet-word">Sheet </span>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="sheet-name">{stepLabels[item]}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className={'sheet-state is-' + saveState} role="status">
          <span className="sheet-no">{p.project ? 'Revision ' + p.project.revision : 'Revision'}</span>
          <span className="sheet-name">
            <i aria-hidden="true" />
            {saveText}
          </span>
        </div>
      </div>
      <main id="main" ref={main} tabIndex={-1}>
        {p.loadError && <Alert>{p.loadError}</Alert>}
        {p.saveError && (
          <div className="recovery">
            <Alert>{p.saveError}</Alert>
            {p.conflicted ? (
              <>
                <button
                  onClick={() => attempt(async () => download(await store.latestSaved(), 'latest-saved-project.json'))}
                >
                  Download latest saved version
                </button>
                <button onClick={() => attempt(store.discardAndLoadLatest)}>Discard my changes and load latest</button>
                <button onClick={() => attempt(store.keepOnTopOfLatest)}>Keep my changes on top of latest</button>
              </>
            ) : (
              <button onClick={store.retry}>Retry save</button>
            )}
            {p.project && (
              <button onClick={() => download(p.project, 'unsaved-project-recovery.json')}>
                Export unsaved recovery copy
              </button>
            )}
            <p>
              {p.conflicted
                ? 'Another save changed this project. Your changes remain in this tab and will not save until you choose an option.'
                : 'Changes remain in this tab.'}
            </p>
          </div>
        )}
        {editor.kind === 'error' && <Alert>{editor.message}</Alert>}
        {c?.status && (!guided || c.lastActionResult?.ok === false) && (
          <div className="policy-status" role={c.lastActionResult?.ok === false ? 'alert' : 'status'}>
            {c.status}
            {c.isDirty ? ' · Policy changes unsaved' : ''}
          </div>
        )}
        {!guided && section !== 'Overview' && (
          <header className="page-heading">
            <h1 tabIndex={-1}>
              {section === 'Wizard'
                ? 'Policy wizard'
                : section === 'Intent'
                  ? 'Policy intent'
                  : section === 'Review'
                    ? 'Review package'
                    : section === 'Policies' && c?.policy
                      ? String(c.policy.document.name ?? 'Policy tools')
                      : section}
            </h1>
            {descriptions[section] && <p>{descriptions[section]}</p>}
          </header>
        )}
        <div className="screen-content">
          {c && p.project && (
            <Activity mode={section === 'Scope' ? 'visible' : 'hidden'}>
              <Scope
                key={p.project.id}
                project={p.project}
                c={c}
                status={p.status}
                update={update}
                flush={store.flush}
                navigate={navigate}
                reloadWorkspace={reloadWorkspace}
                refreshSaved={store.refreshSaved}
                onDirtyChange={setScopeDirty}
              />
            </Activity>
          )}
          {c && p.project && (
            <Activity mode={section === 'Changes' ? 'visible' : 'hidden'}>
              <ReviewChanges
                key={p.project.id}
                project={p.project}
                c={c}
                update={update}
                onContinue={() => navigate('Save & map')}
                onBack={() => navigate('Scope')}
              />
            </Activity>
          )}
          {c && p.project && (
            <Activity mode={section === 'Save & map' ? 'visible' : 'hidden'}>
              <SaveMap
                key={p.project.id}
                c={c}
                project={p.project}
                update={update}
                projectSaved={p.status === 'Saved locally'}
                onContinue={() => navigate('Artifacts')}
                onBack={() => navigate('Changes')}
              />
            </Activity>
          )}
          {c && p.project && (
            <Activity mode={section === 'Artifacts' ? 'visible' : 'hidden'}>
              <ArtifactFlow
                key={p.project.id}
                c={c}
                project={p.project}
                projectSaved={p.status === 'Saved locally'}
                navigate={navigate}
              />
            </Activity>
          )}
          {section === 'Overview' ? (
            <Overview
              project={p.project}
              projects={p.projects}
              openBlocked={scopeDirty || !!c?.isDirty || (p.status !== 'Saved locally' && !!p.project)}
              open={store.open}
              create={async (name, reference) => {
                if (scopeDirty || c?.isDirty)
                  throw new Error('Save the current scope and policy drafts before creating another project.');
                await store.create(name, reference);
                navigate('Scope');
              }}
              navigate={navigate}
            />
          ) : section === 'Device assessment' ? (
            <DeviceAssessment />
          ) : section === 'Settings' && c ? (
            <Settings c={c} theme={theme} setTheme={setTheme} />
          ) : section === 'Archives' && c ? (
            <Archives c={c} />
          ) : section === 'Policies' && c ? (
            <Policies
              c={c}
              projectSaved={p.status === 'Saved locally'}
              project={p.project}
              update={update}
              navigate={navigate}
              refreshSaved={store.refreshSaved}
              onWorkspaceChange={() => location.reload()}
            />
          ) : !p.project ? (
            <Empty title={p.loading ? 'Loading projects…' : 'Open or create a project'}>
              <button className="primary" onClick={() => navigate('Overview')}>
                Go to projects
              </button>
            </Empty>
          ) : section === 'Wizard' ? (
            <Wizard
              project={p.project}
              update={update}
              flush={store.flush}
              exclusive={store.exclusive}
              reloadWorkspace={reloadWorkspace}
              c={c}
            />
          ) : section === 'Institution' ? (
            <>
              <Institution project={p.project} update={update} />
              <ProfileTools project={p.project} update={update} />
            </>
          ) : section === 'Intent' ? (
            <IntentScreen project={p.project} update={update} navigate={navigate} />
          ) : section === 'Evidence' && c ? (
            <Evidence project={p.project} update={update} c={c} />
          ) : section === 'Review' ? (
            <Review project={p.project} navigate={navigate} saved={p.status === 'Saved locally'} />
          ) : (
            !c && (
              <p className="page-body" role="status">
                Loading policy workspace…
              </p>
            )
          )}
        </div>
      </main>
      <footer className="colophon">
        <span>
          Local workbench <code>{location.host}</code>
        </span>
        <span>Scope describes intent, not device inventory. Relution stays read-only.</span>
      </footer>
    </div>
  );
}
