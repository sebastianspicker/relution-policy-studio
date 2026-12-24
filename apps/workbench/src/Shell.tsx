import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import type {Project, ProjectSummary, Section} from './types';
import {
  mainSections,
  pageDescriptions,
  pageTitle,
  pathOf,
  sectionLabel,
  sidebarSection,
  toolSections,
} from './navigation';
import {Icon, focusPageTitle} from './ui';

interface ShellState {
  navigate: (section: Section) => void;
  hasProject: boolean;
  /** Steps that saved data proves complete; see step-completion.ts. */
  done: ReadonlySet<Section>;
}
export const ShellContext = createContext<ShellState>({navigate: () => {}, hasProject: false, done: new Set()});

/** The same three layers as public/brand/mark.svg, drawn inline so that they follow the theme. */
function Mark() {
  return (
    <svg className="mark" viewBox="4 2 24 28" aria-hidden="true">
      <path d="M4 2h16a8 8 0 0 1 8 8H4zM4 12h24a8 8 0 0 1-8 8H4zM4 22h10v8H4z" />
    </svg>
  );
}
function Wordmark({onClick}: {onClick: () => void}) {
  return (
    <button className="wordmark" onClick={onClick} aria-label="Policy Studio for Relution: projects">
      <Mark />
      <span>
        <span className="wordmark-name">Policy Studio</span>
        <span className="wordmark-for">for Relution</span>
      </span>
    </button>
  );
}

export interface SidebarProps {
  section: Section;
  project?: Project;
  projects: ProjectSummary[];
  switchDisabled: boolean;
  onOpen: (id: string) => void;
}
function SidebarContent({
  section,
  project,
  projects,
  switchDisabled,
  onOpen,
  navigate,
}: SidebarProps & {navigate: (section: Section) => void}) {
  const items = (list: Section[]) =>
    list.map(item => (
      <button
        key={item}
        aria-current={sidebarSection(section) === item ? 'page' : undefined}
        onClick={() => navigate(item)}
      >
        <Icon name={item} size={20} />
        {item}
      </button>
    ));
  return (
    <>
      <Wordmark onClick={() => navigate('Overview')} />
      <select
        className="project-switch"
        aria-label="Open project"
        disabled={switchDisabled}
        value={project?.id ?? ''}
        onChange={event => event.target.value && onOpen(event.target.value)}
      >
        <option value="">Choose a project</option>
        {projects.map(row => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
      <nav aria-label="Sections">{items(mainSections)}</nav>
      <nav aria-label="Tools" className="sidebar-tools">
        {items(toolSections)}
      </nav>
    </>
  );
}

/** A fixed column on wide windows; on narrow ones a button opens the same content as a modal dialog. */
export function Sidebar(props: SidebarProps) {
  const {navigate} = useContext(ShellContext);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    const wide = matchMedia('(min-width: 1100px)');
    // The menu button disappears at this width, so the focus it would get back goes to the page title.
    const close = () => {
      if (!wide.matches || !dialog.current?.open) return;
      dialog.current.close();
      focusPageTitle();
    };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);
  // Closing first gives the focus back to the menu button, so that the page title can take it afterwards.
  const leave = (action: () => void) => {
    dialog.current?.close();
    action();
  };
  return (
    <>
      <aside className="sidebar">
        <SidebarContent {...props} navigate={navigate} />
      </aside>
      <header className="menu-bar">
        <Wordmark onClick={() => navigate('Overview')} />
        <button className="menu-button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name="menu" />
        </button>
      </header>
      <dialog
        ref={dialog}
        className="sidebar-dialog"
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={event => event.target === event.currentTarget && event.currentTarget.close()}
      >
        {open && (
          <div className="sidebar">
            <SidebarContent
              {...props}
              navigate={section => leave(() => navigate(section))}
              onOpen={id => leave(() => props.onOpen(id))}
            />
            <button className="sidebar-close" onClick={() => dialog.current?.close()}>
              Close menu
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}

export function TopBar({
  section,
  project,
  saveState,
  saveText,
}: {
  section: Section;
  project?: Project;
  saveState: 'pending' | 'failed' | 'saved' | 'idle';
  saveText: string;
}) {
  const {navigate} = useContext(ShellContext);
  return (
    <div className="top-bar">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <button onClick={() => navigate('Overview')}>{project?.name ?? 'Projects'}</button>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{sectionLabel(section)}</span>
      </nav>
      <div className={'save-state is-' + saveState} role="status">
        {project && <span className="save-revision">Revision {project.revision}</span>}
        <i aria-hidden="true" />
        <span>{saveText}</span>
      </div>
    </div>
  );
}

export function Stepper<T extends string>({
  label,
  steps,
  current,
  name = step => step,
  disabled = () => false,
  done,
  onSelect,
}: {
  label: string;
  steps: readonly T[];
  current: T;
  name?: (step: T) => string;
  disabled?: (step: T) => boolean;
  done?: ReadonlySet<T>;
  onSelect: (step: T) => void;
}) {
  return (
    <nav className="stepper" aria-label={label}>
      <ol>
        {steps.map((step, position) => (
          <li key={step}>
            {/* A step can sit inside a form, where a plain button would submit it. */}
            <button
              type="button"
              aria-current={step === current ? 'step' : undefined}
              disabled={disabled(step)}
              onClick={() => onSelect(step)}
            >
              <span className={done?.has(step) ? 'step-no is-done' : 'step-no'}>
                {done?.has(step) ? <Icon name="check" size={16} /> : position + 1}
              </span>
              <span className="step-name">
                {name(step)}
                {done?.has(step) && <span className="sr-only">, complete</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Title, one line of explanation, the actions of the page and the steps it belongs to. */
export function PageHeading({
  section,
  title = pageTitle(section),
  id,
  actions,
  stepper,
  children = pageDescriptions[section],
}: {
  section: Section;
  title?: string;
  id?: string;
  actions?: ReactNode;
  stepper?: ReactNode;
  children?: ReactNode;
}) {
  const {navigate, hasProject, done} = useContext(ShellContext);
  const path = pathOf(section);
  return (
    <header className="page-heading">
      <div className="page-heading-row">
        <div className="page-heading-text">
          <h1 id={id} tabIndex={-1}>
            {title}
          </h1>
          {children && <p>{children}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {stepper ??
        (path && (
          <Stepper
            label={path.label}
            steps={path.steps}
            current={section}
            name={sectionLabel}
            disabled={() => !hasProject}
            done={done}
            onSelect={navigate}
          />
        ))}
    </header>
  );
}
