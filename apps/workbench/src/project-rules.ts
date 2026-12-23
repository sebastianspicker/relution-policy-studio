import {MAX_PROJECT_LABEL_LENGTH, type CampusWeaveMapping} from 'rexp-studio/browser';
import type {Profile, Project, Row} from './types';

const settingKey = (mapping: CampusWeaveMapping) =>
  JSON.stringify([mapping.workspace_id, mapping.policy_id, mapping.configuration_id, mapping.field]);

/**
 * Stores reviewed mappings. A setting has one owner: a new review by the same intent replaces its earlier one,
 * a mapping of another intent is a conflict.
 */
export function withMappings(
  project: Project,
  plan: Project['compiled_plan'],
  mappings: CampusWeaveMapping[],
): Project {
  const keys = new Set(mappings.map(settingKey));
  for (const mapping of mappings) {
    if (mapping.applicability.length > MAX_PROJECT_LABEL_LENGTH)
      throw new Error(`Shorten the applicability to ${MAX_PROJECT_LABEL_LENGTH} characters.`);
    const owner = project.mappings.find(
      row => settingKey(row) === settingKey(mapping) && row.intent_id !== mapping.intent_id,
    );
    if (!owner) continue;
    const name = project.profile.intents.find(intent => intent.id === owner.intent_id)?.name;
    throw new Error(
      name
        ? `${mapping.field} is already owned by the intent “${name}”. Remove that mapping in Policy tools before saving.`
        : `${mapping.field} is still mapped to a deleted intent. Remove that mapping in Policy tools before saving.`,
    );
  }
  return {
    ...project,
    compiled_plan: plan,
    mappings: [...project.mappings.filter(row => !keys.has(settingKey(row))), ...mappings],
  };
}

/** Mappings no screen lists under an intent, because that intent was deleted. */
export const orphanedMappings = (project: Project) =>
  project.mappings.filter(row => !project.profile.intents.some(intent => intent.id === row.intent_id));

/** Deletes an intent with its mappings and assignments, and what other intents say about depending on it. */
export function withoutIntent(project: Project, id: string): Project {
  const {profile} = project;
  return {
    ...project,
    compiled_plan: null,
    mappings: project.mappings.filter(row => row.intent_id !== id),
    profile: {
      ...profile,
      intents: profile.intents
        .filter(row => row.id !== id)
        .map(row => ({...row, depends_on: row.depends_on.filter(other => other !== id)})),
      assignments: profile.assignments.filter(row => row.intent_id !== id),
    },
  };
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The question before an intent is deleted, naming what goes with it. */
export function deleteIntentQuestion(project: Project, id: string): string {
  const {intents, assignments} = project.profile;
  const intent = intents.find(row => row.id === id);
  const parts = [
    [project.mappings.filter(row => row.intent_id === id).length, 'policy mapping'],
    [assignments.filter(row => row.intent_id === id).length, 'assignment'],
  ] as const;
  const removed = parts.filter(([count]) => count > 0).map(([count, one]) => counted(count, one));
  const evidence = project.evidence.filter(row => row.intent_id === id).length;
  return [
    `Delete the intent “${intent?.name || 'Untitled intent'}”?`,
    removed.length > 0 && `This also removes ${removed.join(' and ')}. The policies keep their settings.`,
    evidence > 0 &&
      `${evidence} evidence ${evidence === 1 ? 'entry stays and refers' : 'entries stay and refer'} to a missing intent.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Names the records of a profile that refer to a record. */
function referringRecords(profile: Profile, id: string): string[] {
  const rows: Row[] = [
    ...profile.organizations,
    ...profile.locations,
    ...profile.cohorts,
    ...profile.intents,
    ...profile.scope_blueprints,
    ...profile.assignments,
    ...profile.rollout_stages,
  ];
  return rows
    .filter(
      row =>
        row.id !== id &&
        Object.entries(row).some(
          ([key, value]) =>
            (key.endsWith('_id') && value === id) ||
            ((key.endsWith('_ids') || key === 'depends_on') && Array.isArray(value) && value.includes(id)),
        ),
    )
    .map(row => row.name || row.id);
}

/** The question before a record is deleted, naming the records that would point at nothing. */
export function deleteRecordQuestion(profile: Profile, row: Row): string {
  const names = referringRecords(profile, row.id);
  const shown = names.slice(0, 5).map(name => `“${name}”`);
  const more = names.length > shown.length ? ` and ${names.length - shown.length} more` : '';
  return (
    `Delete “${row.name || row.id}”?` +
    (names.length > 0 ? ` ${shown.join(', ')}${more} still refer to it and will show a missing record.` : '')
  );
}

export interface ConversionDiagnostic {
  code: string;
  path: string;
  message: string;
}

/** Why a converted v1 profile must not replace the open one: parts that were no v1 profile, or a size the store refuses. */
export function conversionProblem(diagnostics: ConversionDiagnostic[]): string | undefined {
  const unusable = diagnostics.filter(
    item =>
      ['conversion.input_invalid', 'profile.too_long', 'profile.too_many'].includes(item.code) ||
      (item.code === 'record.required_string' && ['$.id', '$.name'].includes(item.path)),
  );
  if (unusable.length === 0) return undefined;
  const shown = unusable.slice(0, 5).map(item => `${item.path} ${item.message}`);
  const more = unusable.length > 5 ? `; and ${unusable.length - 5} more` : '';
  return `This file is not a usable v1 profile: ${shown.join('; ')}${more}. The open profile was not changed.`;
}
