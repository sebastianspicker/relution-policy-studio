import {useState} from 'react';
import {MAX_PROJECT_LABEL_LENGTH, type CampusWeaveMapping} from 'rexp-studio/browser';
import type {EditorController, Project} from './types';
import {digest, request, planner} from './api';
import {orphanedMappings, withMappings} from './project-rules';
import {Field, Alert, JsonView} from './ui';
import {platformLabel} from './scope-model';

export function Mapping({
  project,
  projectSaved,
  update,
  c,
}: {
  project: Project;
  projectSaved: boolean;
  update: (fn: (p: Project) => Project) => void;
  c: EditorController;
}) {
  const [intent, setIntent] = useState('');
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const [applicability, setApplicability] = useState('');
  // The review counts for the configuration and revision it was made for.
  const reviewKey = JSON.stringify([c.selection, c.state.revision]);
  const [reviewedFor, setReviewedFor] = useState('');
  const reviewed = reviewedFor === reviewKey;
  const setReviewed = (value: boolean) => setReviewedFor(value ? reviewKey : '');
  const [projecting, setProjecting] = useState(false);
  const [error, setError] = useState('');
  async function projectValue(mappingId: unknown) {
    setProjecting(true);
    setError('');
    try {
      const result = await request<{mapping_restamped?: boolean}>('/api/campusweave/projection', {
        projectId: project.id,
        expectedRevision: project.revision,
        mappingId,
        expectedWorkspaceRevision: c.state.revision,
      });
      if (result.mapping_restamped === false)
        window.alert(
          'The value was projected, but the project changed at the same time, so this mapping is marked stale. Review and save it again.',
        );
      window.location.reload();
    } catch (e) {
      setError(String(e));
      setProjecting(false);
    }
  }
  async function save() {
    setError('');
    try {
      if (!reviewed || !c.policy || !c.configuration || !c.details || c.isDirty)
        throw new Error('Review the saved policy, platform, field value and applicability first.');
      const mapping: CampusWeaveMapping = {
        id: crypto.randomUUID(),
        intent_id: intent,
        workspace_id: String(c.state.active_workspace_id ?? ''),
        policy_id: c.policy.path,
        configuration_id: String(c.configuration.uuid ?? c.details.uuid ?? ''),
        field,
        value: JSON.parse(value),
        platform: String(c.policy.document.platform ?? ''),
        configuration_type: String(c.details.type ?? ''),
        applicability,
        reviewed: true,
        profile_digest: await digest(project.profile),
        policy_revision: c.state.revision,
      };
      if (!mapping.workspace_id)
        throw new Error('Create or link this policy workspace in the Workspaces tab under Policies first.');
      if (c.state.active_project_id !== project.id)
        throw new Error("The open policy workspace belongs to another project. Open one of this project's workspaces.");
      const profileKey = JSON.stringify(project.profile);
      const compiled = await planner<Record<string, unknown>>('compile', {profile: project.profile});
      if (compiled.valid !== true)
        throw new Error('Resolve the planning diagnostics before saving a mapping. Nothing was saved.');
      update(p => {
        if (JSON.stringify(p.profile) !== profileKey)
          throw new Error('The profile changed during compilation. Nothing was saved; save the mapping again.');
        return withMappings(p, compiled, [mapping]);
      });
      setReviewed(false);
    } catch (e) {
      setError(String(e));
    }
  }
  const orphans = orphanedMappings(project);
  const mappingRow = (m: CampusWeaveMapping, projectable: boolean) => (
    <details key={String(m.id)}>
      <summary>
        {m.field} · {projectable ? 'reviewed mapping' : 'intent deleted'}
      </summary>
      <JsonView value={m} />
      {projectable && (
        <>
          <button
            disabled={c.isDirty || !projectSaved || projecting}
            title={c.isDirty || !projectSaved ? 'Save the policy draft and the project first' : undefined}
            onClick={() => void projectValue(m.id)}
          >
            Project reviewed value
          </button>{' '}
        </>
      )}
      <button className="danger" onClick={() => update(p => ({...p, mappings: p.mappings.filter(x => x.id !== m.id)}))}>
        Remove mapping
      </button>
    </details>
  );
  return (
    <>
      <Field label="Policy intent">
        <select
          value={intent}
          onChange={e => {
            setIntent(e.target.value);
            setReviewed(false);
          }}
        >
          <option value="">Select intent</option>
          {project.profile.intents.map(i => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </Field>
      <details open={!!intent}>
        <summary>Review policy mapping</summary>
        <Field label="Concrete configuration field">
          <input
            value={field}
            onChange={e => {
              setField(e.target.value);
              setReviewed(false);
            }}
            list="configuration-fields"
          />
          <datalist id="configuration-fields">
            {c.template?.fields.map(f => (
              <option key={f.path}>{f.path}</option>
            ))}
          </datalist>
        </Field>
        <Field label="Reviewed value (JSON)">
          <textarea
            value={value}
            onChange={e => {
              setValue(e.target.value);
              setReviewed(false);
            }}
            placeholder="Enter the intended value"
          />
        </Field>
        <Field label="Applicability">
          <textarea
            maxLength={MAX_PROJECT_LABEL_LENGTH}
            value={applicability}
            onChange={e => {
              setApplicability(e.target.value);
              setReviewed(false);
            }}
          />
        </Field>
        <p>
          Platform: {platformLabel(String(c.policy?.document.platform ?? 'Unresolved'))}
          <br />
          Configuration: {String(c.details?.type ?? 'Unresolved')}
        </p>
        <label className="checkbox">
          <input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />I reviewed platform,
          configuration type, value and applicability.
        </label>
        <button disabled={!intent || !field || !applicability || !reviewed || c.isDirty} onClick={() => void save()}>
          Save reviewed mapping
        </button>
      </details>
      {error && <Alert>{error}</Alert>}
      {project.mappings.filter(m => m.intent_id === intent).map(m => mappingRow(m, true))}
      {orphans.length > 0 && (
        <section>
          <h3>Mappings of deleted intents</h3>
          <p className="muted">Their settings stay blocked for other intents until the mapping is removed.</p>
          {orphans.map(m => mappingRow(m, false))}
        </section>
      )}
    </>
  );
}
