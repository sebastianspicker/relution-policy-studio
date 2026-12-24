import type {Section} from './types';

export const mainSections: Section[] = [
  'Overview',
  'Wizard',
  'Institution',
  'Intent',
  'Policies',
  'Evidence',
  'Review',
];
export const toolSections: Section[] = ['Archives', 'Device assessment', 'Settings'];

/** A row of steps shown under the page title. A page belongs to at most one, so two never show at once. */
export interface Path {
  label: string;
  steps: Section[];
}
const projectPath: Path = {
  label: 'Project steps',
  steps: ['Institution', 'Intent', 'Policies', 'Evidence', 'Review'],
};
const guidedPath: Path = {
  label: 'Guided change',
  steps: ['Scope', 'Changes', 'Save & map', 'Artifacts'],
};

export function pathOf(section: Section): Path | undefined {
  return [projectPath, guidedPath].find(path => path.steps.includes(section));
}
export function isGuided(section: Section): boolean {
  return guidedPath.steps.includes(section);
}
/** The guided change edits policies, so the sidebar keeps Policies marked while it runs. */
export function sidebarSection(section: Section): Section {
  return isGuided(section) ? 'Policies' : section;
}
export function sectionLabel(section: Section): string {
  return section === 'Changes' ? 'Review changes' : section;
}
/** The section named by `?view=`; an unknown or missing name opens the overview. */
export function sectionFromSearch(search: string): Section {
  const value = new URLSearchParams(search).get('view');
  return [...mainSections, ...toolSections, ...guidedPath.steps].find(section => section === value) ?? 'Overview';
}

const titles: Partial<Record<Section, string>> = {
  Overview: 'Projects',
  Wizard: 'Policy wizard',
  Intent: 'Policy intent',
  Review: 'Review package',
};
export function pageTitle(section: Section): string {
  return titles[section] ?? sectionLabel(section);
}
export const pageDescriptions: Partial<Record<Section, string>> = {
  Overview:
    'One project plans device policy for one institution, from intended outcome to a reviewed archive. Projects stay in this machine’s private data directory.',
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
