import type {Project, Section} from './types';

/** The parts of the server's review of one saved revision that say whether a step is complete. */
export interface StepReview {
  complete?: boolean;
  unresolved?: unknown[];
  evidence?: {intent_id?: string; current?: boolean}[];
  artifact_manifest?: {
    workspace_id: string;
    policy_revision?: string | null;
    artifact?: {policyRevision?: string} | null;
  }[];
}

const code = (item: unknown) => String((item as {code?: unknown} | null)?.code ?? '');

/**
 * The project steps that saved data proves complete. A step that cannot be proven here stays open, so a missing tick
 * means "not proven", never "wrong". No tick says anything about devices or permission to deploy.
 */
export function completedSteps(
  project: Project,
  {
    catalogDigest,
    openBuild,
    review,
  }: {
    catalogDigest?: string | null;
    /** The open workspace of this project, when its archive is built from the saved policy. */
    openBuild?: {workspace: string; revision: string};
    review?: StepReview;
  },
): ReadonlySet<Section> {
  const done = new Set<Section>();
  const {profile, compiled_plan: plan} = project;
  // Every change of the profile drops the compiled plan, so a stored valid one was made from this profile.
  const compiled = plan !== null && plan.valid === true && !!catalogDigest && plan.catalog_digest === catalogDigest;
  if (compiled && profile.organizations.length > 0 && profile.unresolved.length === 0) done.add('Institution');
  if (
    compiled &&
    profile.intents.length > 0 &&
    profile.intents.every(row => row.outcome && row.platform && row.ownership && row.cohort_ids.length > 0)
  )
    done.add('Intent');
  // The tab knows the build of the open workspace only; for the others the review has to name them.
  const built = new Map<string, string>();
  for (const row of review?.artifact_manifest ?? [])
    if (row.policy_revision && row.artifact?.policyRevision === row.policy_revision)
      built.set(row.workspace_id, row.policy_revision);
  if (openBuild) built.set(openBuild.workspace, openBuild.revision);
  // An archive alone may hold empty policies. The mappings show that it serves the intents of this very profile.
  if (
    compiled &&
    profile.intents.length > 0 &&
    project.workspace_refs.every(row => built.has(row.id)) &&
    profile.intents.every(row => project.mappings.some(mapping => mapping.intent_id === row.id)) &&
    project.mappings.every(
      row =>
        row.reviewed &&
        row.profile_digest === plan.profile_digest &&
        row.policy_revision === built.get(row.workspace_id),
    )
  )
    done.add('Policies');
  if (
    review?.unresolved &&
    profile.intents.length > 0 &&
    profile.intents.every(row => review.evidence?.some(entry => entry.current && entry.intent_id === row.id)) &&
    !review.unresolved.some(item => code(item).endsWith('evidence_missing'))
  )
    done.add('Evidence');
  if (review?.complete === true) done.add('Review');
  return done;
}
