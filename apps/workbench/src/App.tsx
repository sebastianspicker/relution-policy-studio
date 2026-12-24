import {Activity, useEffect, useMemo, useRef, useState} from 'react';
import {useEditorController} from 'rexp-studio/ui';
import {useProject} from './useProject';
import type {Project, Section} from './types';
import {isGuided, sectionFromSearch} from './navigation';
import {PageHeading, ShellContext, Sidebar, TopBar} from './Shell';
import {completedSteps, type StepReview} from './step-completion';
import {Alert, Empty} from './ui';
import {Institution, IntentScreen} from './Planning';
import {Overview} from './Overview';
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
export default function App() {
  const editor = useEditorController();
  const p = useProject();
  const [section, setSection] = useState<Section>(() => sectionFromSearch(location.search));
  const [scopeDirty, setScopeDirty] = useState(false);
  const [review, setReview] = useState<{of: string; value: StepReview}>();
  const [theme, setTheme] = useState(() => localStorage.getItem('campusweave:theme') ?? 'light');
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
  const guided = isGuided(section);
  function navigate(next: Section) {
    if (next !== section && !mayLeaveAnswer()) return;
    setSection(next);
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
    const handler = () => setSection(sectionFromSearch(location.search));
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
  // Evidence and Review load the server's review for themselves; its answer counts while nothing it covers has changed.
  const reviewed = JSON.stringify([projectId, p.project?.revision, c?.state.revision, c?.state.output_artifact_digest]);
  const onReview = (value: StepReview) => setReview({of: reviewed, value});
  const done = useMemo(
    () =>
      p.project
        ? completedSteps(p.project, {
            catalogDigest: c?.state.campusweave_catalog_digest,
            openBuild:
              c?.hasCurrentBuild && c.state.active_project_id === projectId && c.state.active_workspace_id
                ? {workspace: c.state.active_workspace_id, revision: c.state.revision}
                : undefined,
            review: review?.of === reviewed && p.status === 'Saved locally' ? review.value : undefined,
          })
        : new Set<Section>(),
    [p.project, p.status, c?.state, c?.hasCurrentBuild, review, reviewed],
  );
  const draftOpen = scopeDirty || !!c?.isDirty;
  const switchBlocked = draftOpen || (p.status !== 'Saved locally' && !!p.project);
  // The tools work without a project, but the policy ones need the editor, which can still be loading or have failed.
  const worksAlone = section === 'Device assessment' || (!!c && ['Policies', 'Archives', 'Settings'].includes(section));
  return (
    <ShellContext value={{navigate, hasProject: !!p.project, done}}>
      <div className="app-shell">
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <Sidebar
          section={section}
          project={p.project}
          projects={p.projects}
          switchDisabled={switchBlocked}
          onOpen={id => attempt(() => store.open(id).then(() => navigate('Scope')))}
        />
        <div className="app-body">
          <TopBar section={section} project={p.project} saveState={saveState} saveText={saveText} />
          <main id="main" ref={main} tabIndex={-1}>
            {p.loadError && <Alert>{p.loadError}</Alert>}
            {p.saveError && (
              <div className="recovery">
                <Alert>{p.saveError}</Alert>
                {p.conflicted ? (
                  <>
                    <button
                      onClick={() =>
                        attempt(async () => download(await store.latestSaved(), 'latest-saved-project.json'))
                      }
                    >
                      Download latest saved version
                    </button>
                    <button onClick={() => attempt(store.discardAndLoadLatest)}>
                      Discard my changes and load latest
                    </button>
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
                  openBlocked={switchBlocked}
                  open={store.open}
                  create={async (name, reference) => {
                    if (draftOpen)
                      throw new Error('Save the current scope and policy drafts before creating another project.');
                    await store.create(name, reference);
                    navigate('Scope');
                  }}
                  restore={file => attempt(() => store.restore(file))}
                  navigate={navigate}
                />
              ) : !p.project && !worksAlone ? (
                <>
                  <PageHeading section={section} />
                  <Empty title={p.loading ? 'Loading projects…' : 'Open or create a project'}>
                    <button className="primary" onClick={() => navigate('Overview')}>
                      Go to projects
                    </button>
                  </Empty>
                </>
              ) : section === 'Device assessment' ? (
                <>
                  <PageHeading section={section} />
                  <DeviceAssessment />
                </>
              ) : section === 'Wizard' && p.project ? (
                <Wizard
                  project={p.project}
                  update={update}
                  flush={store.flush}
                  exclusive={store.exclusive}
                  reloadWorkspace={reloadWorkspace}
                  c={c}
                />
              ) : section === 'Institution' && p.project ? (
                <>
                  <PageHeading section={section} />
                  <Institution project={p.project} update={update} />
                  <ProfileTools project={p.project} update={update} />
                </>
              ) : section === 'Intent' && p.project ? (
                <IntentScreen project={p.project} update={update} navigate={navigate} />
              ) : section === 'Review' && p.project ? (
                <Review
                  project={p.project}
                  navigate={navigate}
                  saved={p.status === 'Saved locally'}
                  onReview={onReview}
                />
              ) : !c ? (
                <>
                  <PageHeading section={section} />
                  <p className="page-body" role="status">
                    Loading policy workspace…
                  </p>
                </>
              ) : section === 'Policies' ? (
                <Policies
                  c={c}
                  projectSaved={p.status === 'Saved locally'}
                  project={p.project}
                  update={update}
                  navigate={navigate}
                  refreshSaved={store.refreshSaved}
                  onWorkspaceChange={() => location.reload()}
                />
              ) : section === 'Evidence' && p.project ? (
                <>
                  <PageHeading section={section} />
                  <Evidence project={p.project} update={update} c={c} onReview={onReview} />
                </>
              ) : section === 'Settings' ? (
                <>
                  <PageHeading section={section} />
                  <Settings c={c} theme={theme} setTheme={setTheme} />
                </>
              ) : (
                section === 'Archives' && (
                  <>
                    <PageHeading section={section} />
                    <Archives c={c} />
                  </>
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
      </div>
    </ShellContext>
  );
}
