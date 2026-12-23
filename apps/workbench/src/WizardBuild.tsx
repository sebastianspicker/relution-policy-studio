import {useMemo, useState} from 'react';
import {
  applyDefaults,
  INSTITUTION_KIND,
  setAsideUnknownAnswers,
  splitOpenItems,
  validateAnswersFile,
  type WizardScore,
} from 'rexp-studio/browser';
import {download, request} from './api';
import type {Project} from './types';
import {Alert, Field} from './ui';
import {fetchFile, handOver, isStale, rowLabel, type BuildResult, type WizardContext} from './wizard-model';

export function WizardBuild({ctx}: {ctx: WizardContext}) {
  const {catalog, file, project, units, c} = ctx;
  const {busy, error, built} = ctx.build;
  const setError = (text: string) => ctx.setBuild({error: text});
  const [handing, setHanding] = useState('');
  const open = useMemo(() => splitOpenItems(catalog, file), [catalog, file]);
  const problems = useMemo(() => validateAnswersFile(catalog, file), [catalog, file]);
  const unknown = useMemo(() => setAsideUnknownAnswers(catalog, file).moved.length, [catalog, file]);
  const stale = useMemo(() => built !== undefined && isStale(built, file), [built, file]);
  const firstOpen = (institution: boolean) =>
    units.find(
      unit => unit.state === 'open' && unit.members.some(member => (member.kind === INSTITUTION_KIND) === institution),
    );
  const keySet = c?.state.keySet === true;

  async function build(draft: boolean) {
    // Files of an earlier build are not the result of this one.
    ctx.setBuild({busy: true, error: '', built: undefined});
    try {
      // The mode's defaults become recorded answers before the server reads the saved file.
      ctx.edit(current => applyDefaults(catalog, current));
      const result = await ctx.exclusive(saved =>
        request<{project: Project; score: WizardScore | null; files: BuildResult['files']}>('/api/wizard/build', {
          projectId: project.id,
          expectedRevision: saved.revision,
          draft,
        }),
      );
      const {score, files} = result;
      ctx.setBuild({busy: false, built: {score, files, draft, answers: result.project.wizard ?? file}});
    } catch (cause) {
      ctx.setBuild({busy: false, error: cause instanceof Error ? cause.message : String(cause)});
    }
  }

  async function save(name: string) {
    try {
      download(await fetchFile(project.id, name), name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function openInPolicies(kind: string, department: string | undefined) {
    setError('');
    try {
      await handOver(ctx, kind, department, setHanding);
      setHanding('Opening Policies…');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setHanding('');
    }
  }

  return (
    <div className="wizard-build">
      <section>
        <h3>Open questions</h3>
        {open.device.length === 0 ? (
          <p>Every asked device item has your answer.</p>
        ) : (
          <p>
            {open.device.length} device items still wait for your answer.{' '}
            {firstOpen(false) && (
              <button className="row-button" onClick={() => ctx.openUnit(firstOpen(false)!.id, 'Questions')}>
                Go to the first open question
              </button>
            )}
          </p>
        )}
        {open.institution.length > 0 && (
          <p>
            {open.institution.length} questions of the institution questionnaire are still open. They do not block a
            build and count as unanswered in the score.{' '}
            {firstOpen(true) && (
              <button className="row-button" onClick={() => ctx.openUnit(firstOpen(true)!.id, 'Questions')}>
                Go to the first open institution question
              </button>
            )}
          </p>
        )}
        <p className="muted">
          “Build” needs every asked device item answered. “Build draft” builds now and counts open items against the
          score.
        </p>
      </section>

      <section>
        <h3>Problems in the answers</h3>
        {problems.length === 0 ? (
          <p>No problems found.</p>
        ) : (
          <ul className="wizard-problems">
            {problems.slice(0, 50).map(problem => (
              <li key={problem}>{problem}</li>
            ))}
            {problems.length > 50 && <li>and {problems.length - 50} more</li>}
          </ul>
        )}
        {unknown > 0 && (
          <>
            <p>
              {unknown} answers belong to questions, departments or device kinds that no longer exist, for example after
              a catalogue update. Set aside, they stay in the answers file but are neither built nor scored.
            </p>
            <button onClick={() => ctx.edit(current => setAsideUnknownAnswers(catalog, current).file)}>
              Set these answers aside
            </button>
          </>
        )}
      </section>

      <section>
        <h3>Archive passphrase</h3>
        <p>
          {keySet ? 'Passphrase is set for this session.' : 'No passphrase set. Archives are not built without one.'}
        </p>
        {c && !keySet && (
          <>
            <Field label="Passphrase">
              <input
                type="password"
                autoComplete="new-password"
                value={c.keyValue}
                onChange={event => c.setKeyValue(event.target.value)}
              />
            </Field>
            <button disabled={!c.keyValue} onClick={() => void c.setActiveKey()}>
              Set passphrase
            </button>
            <p className="muted">
              At least 16 characters with at least 8 different characters. It is the archive's only protection.
            </p>
          </>
        )}
      </section>

      <div className="wizard-actions">
        <button
          className="primary"
          disabled={busy || open.device.length > 0 || problems.length > 0 || !keySet}
          onClick={() => void build(false)}
        >
          Build
        </button>
        <button disabled={busy || problems.length > 0 || !keySet} onClick={() => void build(true)}>
          Build draft
        </button>
        {busy && <span role="status">Building…</span>}
      </div>
      {error && <Alert>{error}</Alert>}

      {built && (
        <section>
          <h3>Built archives{built.draft && ' (draft)'}</h3>
          {built.draft && <p>This is a draft: questions that were open at the time are not decided in it.</p>}
          {stale && <Alert>The answers changed after this build. Build again to get files with the new answers.</Alert>}
          <ul className="wizard-files">
            {built.files.map(entry => {
              const [kind = entry.kind, department] = entry.kind.split('--');
              const isArchive = entry.name.endsWith('.rexp');
              const label = isArchive
                ? rowLabel(ctx, department === undefined ? kind : `${kind}/${department}`)
                : entry.kind === 'import-sheet'
                  ? 'Import sheet'
                  : entry.name;
              return (
                <li key={entry.name}>
                  <button onClick={() => void save(entry.name)}>
                    Download {entry.name}
                    {isArchive || entry.kind === 'import-sheet' ? ` (${label})` : ''}
                  </button>{' '}
                  {isArchive && (
                    <button
                      disabled={!!handing || !c || c.isDirty}
                      onClick={() => void openInPolicies(kind, department)}
                    >
                      Open in Policies
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="muted">
            “Open in Policies” creates a new policy workspace in this project, imports the archive into it and opens the
            Policies section. It uses the passphrase set above.
            {c?.isDirty && ' Save the policy draft in the editor first.'}
          </p>
          {handing && <p role="status">{handing}</p>}
          <button className="primary" onClick={() => ctx.setStep('Score')}>
            See the score
          </button>
        </section>
      )}
    </div>
  );
}
