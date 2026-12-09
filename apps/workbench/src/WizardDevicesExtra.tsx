import {useState} from 'react';
import {
  DEPARTMENT_ID_PATTERN,
  INSTITUTION_KIND,
  WIZARD_MODES,
  type QuestionCatalog,
  type WizardAnswersFile,
  type WizardDepartment,
  type WizardDeviceChoice,
  type WizardMode,
} from 'rexp-studio/browser';
import {Field} from './ui';
import {modeLabels} from './wizard-model';

type Edit = (change: (file: WizardAnswersFile) => WizardAnswersFile) => void;

/** "Same as the run" is stored as no mode at all. */
export function KindModeField({
  choice,
  change,
}: {
  choice: WizardDeviceChoice;
  change: (patch: Partial<WizardDeviceChoice>) => void;
}) {
  return (
    <Field label="Questions for this kind">
      <select
        value={choice.mode ?? ''}
        onChange={event => change({mode: (event.target.value || undefined) as WizardMode | undefined})}
      >
        <option value="">Same as the run</option>
        {WIZARD_MODES.map(mode => (
          <option key={mode} value={mode}>
            {modeLabels[mode]}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function InstitutionBlock({
  catalog,
  file,
  choice,
  toggle,
  change,
}: {
  catalog: QuestionCatalog;
  file: WizardAnswersFile | undefined;
  choice: WizardDeviceChoice | undefined;
  toggle: (on: boolean) => void;
  change: (patch: Partial<WizardDeviceChoice>) => void;
}) {
  const answered = Object.values(file?.answers[INSTITUTION_KIND] ?? {}).filter(entry => entry.by === 'user').length;
  const total = catalog.summary.organizationalControls;
  return (
    <fieldset className="wizard-box">
      <legend>Institution</legend>
      <label className="wizard-check">
        <input type="checkbox" checked={choice !== undefined} onChange={event => toggle(event.target.checked)} />
        <span>
          Institution questionnaire
          <small>
            The organizational and infrastructure Grundschutz++ controls, answered once for the institution ({total}{' '}
            questions). It builds no policy archive.
          </small>
        </span>
      </label>
      {choice && (
        <>
          <p className="muted">
            {answered} of {total} answered by you.
          </p>
          <div className="wizard-grid">
            <KindModeField choice={choice} change={change} />
          </div>
        </>
      )}
    </fieldset>
  );
}

/** A lower-case id of a-z, 0-9 and "-", at most 32 characters, unique among `taken`. */
function departmentId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/gu, '')
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+/u, '')
      .slice(0, 32)
      .replace(/-+$/u, '') || 'department';
  let id = base;
  for (let n = 2; taken.has(id) || !DEPARTMENT_ID_PATTERN.test(id); n++) {
    const suffix = `-${n}`;
    id = base.slice(0, 32 - suffix.length) + suffix;
  }
  return id;
}

export function DepartmentsEditor({
  choice,
  label,
  file,
  edit,
}: {
  choice: WizardDeviceChoice;
  label: string;
  file: WizardAnswersFile;
  edit: Edit;
}) {
  const [name, setName] = useState('');
  const departments = choice.departments ?? [];

  function setDepartments(
    next: readonly WizardDepartment[],
    answers: WizardAnswersFile['departmentAnswers'] = file.departmentAnswers,
  ) {
    edit(current => {
      const kinds = current.devices.kinds.map(entry =>
        entry.kind === choice.kind ? {...entry, departments: next.length > 0 ? next : undefined} : entry,
      );
      const {departmentAnswers: _old, ...rest} = current;
      return {
        ...rest,
        devices: {...current.devices, kinds},
        ...(answers && Object.keys(answers).length > 0 ? {departmentAnswers: answers} : {}),
      };
    });
  }
  function patch(id: string, change: Partial<WizardDepartment>) {
    setDepartments(departments.map(entry => (entry.id === id ? {...entry, ...change} : entry)));
  }
  function add() {
    const text = name.trim();
    if (text === '') return;
    setDepartments([...departments, {id: departmentId(text, new Set(departments.map(entry => entry.id))), name: text}]);
    setName('');
  }
  function remove(department: WizardDepartment) {
    const count = Object.keys(file.departmentAnswers?.[choice.kind]?.[department.id] ?? {}).length;
    if (
      !window.confirm(
        `Remove the department "${department.name}" from ${label}? ${count} department answer${count === 1 ? '' : 's'} go${count === 1 ? 'es' : ''} with it.`,
      )
    )
      return;
    const {[department.id]: _removed, ...others} = file.departmentAnswers?.[choice.kind] ?? {};
    const {[choice.kind]: _kind, ...otherKinds} = file.departmentAnswers ?? {};
    setDepartments(
      departments.filter(entry => entry.id !== department.id),
      Object.keys(others).length > 0 ? {...otherKinds, [choice.kind]: others} : otherKinds,
    );
  }

  return (
    <section className="wizard-departments">
      <h4>Departments</h4>
      <p className="muted">
        Departments that need different answers get their own package: a base policy holds what all departments share
        and one package per department holds what differs.
      </p>
      <ul className="wizard-files">
        {departments.map(department => (
          <li key={department.id} className="wizard-department-row">
            <Field label={`Name of department ${department.id} in ${label}`}>
              <input value={department.name} onChange={event => patch(department.id, {name: event.target.value})} />
            </Field>
            <Field label={`Fleet size of ${department.name || department.id} (devices)`}>
              <input
                type="number"
                min={0}
                value={department.count ?? ''}
                onChange={event =>
                  patch(department.id, {count: event.target.value === '' ? undefined : Number(event.target.value)})
                }
              />
            </Field>
            <button onClick={() => remove(department)}>Remove {department.name || department.id}</button>
          </li>
        ))}
      </ul>
      <div className="wizard-department-row">
        <Field label={`New department in ${label}`}>
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') add();
            }}
          />
        </Field>
        <button disabled={name.trim() === ''} onClick={add}>
          Add department
        </button>
      </div>
    </section>
  );
}
