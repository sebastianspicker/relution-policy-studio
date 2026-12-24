import {blankIntent, type Intent, type Profile, type Project, type Row} from './types';

// [planner value, label, workspace platform]; an outcome that spans platforms has no single workspace platform.
export const platformOptions: ReadonlyArray<readonly [string, string, string | undefined]> = [
  ['ios_ipados', 'iOS / iPadOS', 'IOS'],
  ['macos', 'macOS', 'MACOS'],
  ['windows', 'Windows', 'WINDOWS'],
  ['android_enterprise', 'Android Enterprise', 'ANDROID_ENTERPRISE'],
  ['cross_platform_outcome', 'Cross-platform outcome', undefined],
];
/** The readable name of a platform, stored in a profile or named by a catalogue; an unknown one is shown as it is. */
export function platformLabel(value: string): string {
  return platformOptions.find(([stored, , code]) => stored === value || code === value)?.[1] ?? value;
}

export interface ScopeDraft {
  intentId: string;
  name: string;
  outcome: string;
  organization: string;
  location: string;
  cohort: string;
  ownership: string;
  platform: string;
  scope: string;
  stage: string;
  role: string;
  layer: number | null;
  references?: Partial<
    Record<'organizations' | 'locations' | 'cohorts' | 'scope_blueprints' | 'rollout_stages', string>
  >;
}
const firstId = (value: unknown) => (Array.isArray(value) ? String(value[0] ?? '') : '');
const named = (rows: Row[], id: string) => rows.find(row => row.id === id)?.name ?? '';

export function scopeDraft(project: Pick<Project, 'profile'>, intentId?: string): ScopeDraft {
  const p = project.profile;
  const intent = p.intents.find(row => row.id === intentId) ?? p.intents[0] ?? blankIntent();
  const cohort = p.cohorts.find(row => row.id === intent.cohort_ids[0]);
  const scope = p.scope_blueprints.find(row => row.id === intent.scope_ids[0]);
  const assignment = p.assignments.find(row => row.intent_id === intent.id && row.scope_id === scope?.id);
  return {
    intentId: intent.id,
    name: p.intents.length ? intent.name : '',
    outcome: intent.outcome,
    organization: named(p.organizations, String(cohort?.organization_id ?? firstId(scope?.organization_ids))),
    location: named(p.locations, firstId(cohort?.location_ids) || firstId(scope?.location_ids)),
    cohort: cohort?.name ?? '',
    ownership: intent.ownership ?? '',
    platform: intent.platform,
    scope: scope?.name ?? '',
    stage: named(p.rollout_stages, String(assignment?.rollout_stage_id ?? '')),
    role: intent.role ?? '',
    layer: intent.layer,
    references: {
      organizations: String(cohort?.organization_id ?? firstId(scope?.organization_ids)),
      locations: firstId(cohort?.location_ids) || firstId(scope?.location_ids),
      cohorts: cohort?.id,
      scope_blueprints: scope?.id,
      rollout_stages: String(assignment?.rollout_stage_id ?? ''),
    },
  };
}

const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
/** Puts the id in the shown first place; the other entries stay. Without an id nothing changes. */
const replaceFirst = (ids: string[], id?: string) =>
  !id ? [...ids] : ids.includes(id) ? [id, ...ids.filter(value => value !== id)] : [id, ...ids.slice(1)];

/** Names what other intents have of a cohort or scope, also through a scope of theirs. */
function otherUsers(profile: Profile, intentId: string, id: string, seen = new Set<string>()): string[] {
  if (seen.has(id)) return [];
  seen.add(id);
  const uses = (row: Row) =>
    [...list(row.cohort_ids), ...list(row.scope_ids), ...list(row.depends_on), row.scope_id].includes(id);
  return [
    ...profile.intents.filter(row => row.id !== intentId && uses(row)).map(row => row.name || row.id),
    ...profile.assignments.filter(row => row.intent_id !== intentId && uses(row)).map(row => row.name || row.id),
    ...profile.scope_blueprints.filter(uses).flatMap(row => otherUsers(profile, intentId, row.id, seen)),
  ];
}

/**
 * The form shows the organization and location of the intent's cohort, or of its scope where the cohort has none. Only
 * a place the user changed is written: another cohort brings its own along. It goes to the record that shows it, if
 * this intent alone uses that; a record others use too is not changed behind their back. An empty field is unfinished,
 * not a wish to clear what is saved.
 */
function moveToPlace(
  next: Profile,
  draft: ScopeDraft,
  before: ScopeDraft,
  place: {organization?: Row; location?: Row},
  cohort?: Row,
  scope?: Row,
) {
  for (const field of ['organization', 'location'] as const) {
    const wanted = place[field]?.id;
    if (!wanted || draft[field].trim() === before[field]) continue;
    const placesOf = (row: Row) =>
      field === 'location'
        ? list(row.location_ids)
        : list(row === cohort ? [row.organization_id ?? []].flat() : row.organization_ids);
    const usersOf = (row: Row) => otherUsers(next, draft.intentId, row.id);
    const shows = cohort && (!scope || placesOf(cohort).length > 0 || usersOf(cohort).length === 0) ? cohort : scope;
    for (const row of [shows === cohort ? cohort : undefined, scope]) {
      if (!row) continue;
      const places = placesOf(row);
      if (row === shows ? places[0] === wanted : places.length === 0 || places.includes(wanted)) continue;
      const kind = row === cohort ? 'cohort' : 'scope';
      const [user] = usersOf(row);
      if (user !== undefined) {
        const has = `The ${kind} “${row.name}” has ${places.length > 0 ? 'another' : 'no'} ${field} and is also used by “${user}”.`;
        if (places.length > 0)
          throw new Error(`${has} Enter a new ${kind} name, or change this ${kind} in Institution tools.`);
        const own = scope
          ? 'Enter a new scope name for this intent'
          : 'Enter a scope for this intent, which can hold it';
        throw new Error(`${has} ${own}, or set the ${field} for all of them in Institution tools.`);
      }
      if (field === 'location') row.location_ids = replaceFirst(places, wanted);
      else if (row === cohort) row.organization_id = wanted;
      else row.organization_ids = replaceFirst(places, wanted);
    }
  }
}

/** Reuse named records without changing shared constraints; append only explicit new records. */
export function applyScopeDraft(profile: Profile, draft: ScopeDraft): Profile {
  if (draft.stage.trim() && !draft.scope.trim())
    throw new Error('Enter a scope as well: the rollout stage is stored with it.');
  const next = structuredClone(profile);
  const row = (
    collection: 'organizations' | 'locations' | 'cohorts' | 'scope_blueprints' | 'rollout_stages',
    name: string,
    fields: Record<string, unknown>,
  ) => {
    if (!name.trim()) return undefined;
    const matches = next[collection].filter(item => item.name === name.trim());
    const original = matches.find(item => item.id === draft.references?.[collection]);
    if (original) return original;
    if (matches.length > 1)
      throw new Error(
        `More than one ${collection.replaceAll('_', ' ')} record is named “${name.trim()}”. Choose an unambiguous name in Institution tools before continuing.`,
      );
    if (matches[0]) return matches[0];
    const created: Row = {id: crypto.randomUUID(), name: name.trim(), requirements: [], ...fields};
    next[collection].push(created);
    return created;
  };
  const organization = row('organizations', draft.organization, {parent_id: null, description: null});
  const location = row('locations', draft.location, {organization_id: organization?.id ?? null, description: null});
  const cohort = row('cohorts', draft.cohort, {
    organization_id: organization?.id ?? null,
    location_ids: location ? [location.id] : [],
    role: draft.role || null,
    ownership: draft.ownership || null,
  });
  const scope = row('scope_blueprints', draft.scope, {
    cohort_ids: cohort ? [cohort.id] : [],
    organization_ids: organization ? [organization.id] : [],
    location_ids: location ? [location.id] : [],
    platforms: draft.platform ? [draft.platform] : [],
    ownerships: draft.ownership ? [draft.ownership] : [],
    roles: draft.role ? [draft.role] : [],
    depends_on: [],
  });
  const stage = row('rollout_stages', draft.stage, {order: next.rollout_stages.length, depends_on: []});
  const previous = next.intents.find(item => item.id === draft.intentId);
  const intent: Intent = {
    ...(previous ?? blankIntent()),
    id: draft.intentId,
    name: draft.name,
    outcome: draft.outcome,
    platform: draft.platform,
    ownership: draft.ownership,
    role: draft.role,
    layer: draft.layer,
    cohort_ids: replaceFirst(previous?.cohort_ids ?? [], cohort?.id),
    scope_ids: replaceFirst(previous?.scope_ids ?? [], scope?.id),
  };
  next.intents = previous
    ? next.intents.map(item => (item.id === intent.id ? intent : item))
    : [...next.intents, intent];
  const before = previous ? scopeDraft({profile}, draft.intentId) : {...draft, organization: '', location: ''};
  moveToPlace(next, draft, before, {organization, location}, cohort, scope);
  if (scope) {
    const assignment =
      next.assignments.find(item => item.intent_id === intent.id && item.scope_id === scope.id) ??
      next.assignments.find(item => item.intent_id === intent.id && item.scope_id === previous?.scope_ids[0]);
    if (assignment)
      next.assignments = next.assignments.map(item =>
        item.id === assignment.id
          ? {...item, scope_id: scope.id, rollout_stage_id: stage?.id ?? item.rollout_stage_id}
          : item,
      );
    else
      next.assignments.push({
        id: crypto.randomUUID(),
        name: draft.name + ' assignment',
        intent_id: intent.id,
        scope_id: scope.id,
        rollout_stage_id: stage?.id ?? null,
        requirements: [],
      });
  }
  return next;
}
