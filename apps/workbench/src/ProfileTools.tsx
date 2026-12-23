import {useState} from 'react';
import {download, planner} from './api';
import {conversionProblem, type ConversionDiagnostic} from './project-rules';
import type {Profile, Project} from './types';
import {Field} from './ui';

export function ProfileTools({project, update}: {project: Project; update: (fn: (p: Project) => Project) => void}) {
  const [result, setResult] = useState<unknown>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function compile() {
    setBusy(true);
    setError('');
    try {
      const profileKey = JSON.stringify(project.profile);
      const output = await planner<Record<string, unknown>>('compile', {profile: project.profile});
      let changed = false;
      // update() runs the change synchronously, so `changed` is set before it is read.
      update(p => ((changed = JSON.stringify(p.profile) !== profileKey) ? p : {...p, compiled_plan: output}));
      if (changed) throw new Error('The profile changed during compilation. Compile the current profile again.');
      setResult(output);
      setError('');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="profile-tools">
      <button disabled={busy} onClick={() => void compile()}>
        {busy ? 'Compiling intent…' : 'Validate and compile intent'}
      </button>
      <button onClick={() => download(project.profile, 'profile-v2.json')}>Export profile</button>
      <Field label="Convert v1 profile">
        <input
          type="file"
          accept="application/json,.json"
          onChange={e => {
            const input = e.target;
            const file = input.files?.[0];
            input.value = '';
            if (!file) return;
            setError('');
            void file
              .text()
              .then(text =>
                planner<{profile: Profile; diagnostics: ConversionDiagnostic[]; valid: boolean}>('convert-v1', {
                  profile: JSON.parse(text),
                }),
              )
              .then(v => {
                const problem = conversionProblem(v.diagnostics);
                if (problem) throw new Error(problem);
                if (
                  !window.confirm(
                    `Replace the open project's profile with the converted v1 profile?\n\n` +
                      `${project.mappings.length} existing mapping(s) and ${project.evidence.length} evidence entr${project.evidence.length === 1 ? 'y' : 'ies'} ` +
                      'refer to the old intents and will no longer match the converted profile. They are not deleted.',
                  )
                )
                  return;
                setResult({valid: v.valid, diagnostics: v.diagnostics});
                update(p => ({...p, profile: v.profile, compiled_plan: null}));
              })
              .catch(e => setError(String(e)));
          }}
        />
      </Field>
      {error && <p role="alert">{error}</p>}
      {result !== undefined && (
        <details open>
          <summary>Planning diagnostics</summary>
          <pre className="result">{JSON.stringify(result, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
