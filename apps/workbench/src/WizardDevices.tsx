import {useDeferredValue, useMemo} from 'react';
import {
  DEFAULT_CATALOGUE_WEIGHTS,
  INSTITUTION_KIND,
  WIZARD_MODES,
  chosenBenchmark,
  createEmptyAnswersFile,
  questionUnits,
  type ProtectionLevel,
  type ProtectionNeed,
  type QuestionCatalog,
  type WizardAnswersFile,
  type WizardCatalogueId,
  type WizardDeviceChoice,
  type WizardMode,
} from 'rexp-studio/browser';
import type {Project} from './types';
import {Field} from './ui';
import {DepartmentsEditor, InstitutionBlock, KindModeField} from './WizardDevicesExtra';
import {catalogueTitle, modeLabels, useLabels, type WizardIndex, type WizardStep} from './wizard-model';

interface Props {
  project: Project;
  catalog: QuestionCatalog;
  index: WizardIndex;
  update: (change: (project: Project) => Project) => void;
  setStep: (step: WizardStep) => void;
}

type FactSpec = {key: string; label: string; options?: string[]; platforms: string[]};
// Which hardware, edition and join-state facts concern which platform (plan section 3).
const FACTS: FactSpec[] = [
  {key: 'cellular', label: 'Has cellular connectivity', platforms: ['IOS', 'ANDROID_ENTERPRISE']},
  {key: 'appleSilicon', label: 'Apple silicon', platforms: ['MACOS']},
  {key: 'tpm', label: 'TPM present', platforms: ['WINDOWS']},
  {key: 'externalAudio', label: 'Uses external audio interfaces', platforms: ['WINDOWS']},
  {key: 'edition', label: 'Windows edition', options: ['Pro', 'Enterprise', 'Education'], platforms: ['WINDOWS']},
  {key: 'joinState', label: 'Join state', options: ['AD', 'hybrid', 'Entra'], platforms: ['WINDOWS']},
];

export function WizardDevices({project, catalog, index, update, setStep}: Props) {
  const file = project.wizard;

  function edit(change: (file: WizardAnswersFile) => WizardAnswersFile) {
    update(current => (current.wizard ? {...current, wizard: change(current.wizard)} : current));
  }
  function editDevices(change: (devices: WizardAnswersFile['devices']) => WizardAnswersFile['devices']) {
    edit(current => ({...current, devices: change(current.devices)}));
  }
  function toggleKind(kind: string, on: boolean) {
    update(current => {
      if (!current.wizard) {
        if (!on) return current;
        const created = createEmptyAnswersFile(catalog, [kind], {
          mode: 'normal',
          level: 'managed',
          need: 'normal',
          serverRelease: catalog.serverRelease,
        });
        return {...current, wizard: created};
      }
      const kinds = on
        ? [...current.wizard.devices.kinds, {kind}]
        : current.wizard.devices.kinds.filter(choice => choice.kind !== kind);
      return {...current, wizard: {...current.wizard, devices: {...current.wizard.devices, kinds}}};
    });
  }
  function change(kind: string, patch: Partial<WizardDeviceChoice>) {
    editDevices(devices => ({
      ...devices,
      kinds: devices.kinds.map(choice => (choice.kind === kind ? {...choice, ...patch} : choice)),
    }));
  }
  function setVersion(choice: WizardDeviceChoice, part: 'minimum' | 'newest', value: string) {
    const next = {...choice.osVersion, [part]: value.trim() || undefined};
    change(choice.kind, {osVersion: next.minimum || next.newest ? next : undefined});
  }
  function setFact(choice: WizardDeviceChoice, key: string, value: string | boolean | undefined) {
    const facts = {...choice.facts};
    if (value === undefined || value === '') delete facts[key];
    else facts[key] = value;
    change(choice.kind, {facts});
  }
  function moveCatalogue(position: number, step: -1 | 1) {
    editDevices(devices => {
      const next = [...devices.catalogues];
      [next[position], next[position + step]] = [next[position + step]!, next[position]!];
      return {...devices, catalogues: next};
    });
  }
  function toggleCatalogue(id: WizardCatalogueId, on: boolean) {
    editDevices(devices => ({
      ...devices,
      catalogues: on ? [...devices.catalogues, id] : devices.catalogues.filter(entry => entry !== id),
    }));
  }
  function setWeight(id: WizardCatalogueId, text: string) {
    editDevices(devices => {
      const weights = {...devices.weights};
      const value = Number(text);
      if (text.trim() === '' || Number.isNaN(value) || value < 0) delete weights[id];
      else weights[id] = value;
      return {...devices, weights};
    });
  }

  // Counting asks the engine for all three modes; only inputs that change the scope may trigger it.
  const scopeKey = file
    ? JSON.stringify([
        file.devices.kinds.map(choice => [choice.kind, choice.osVersion?.newest ?? '', choice.mode ?? '']),
        file.devices.protectionNeed,
        file.devices.protectionLevel,
        file.devices.catalogues,
      ])
    : '';
  const deferredKey = useDeferredValue(scopeKey);
  const counts = useMemo(() => {
    if (!file || file.devices.kinds.length === 0) return undefined;
    return Object.fromEntries(
      WIZARD_MODES.map(mode => {
        const asked = questionUnits(catalog, file, mode).filter(unit => unit.asked);
        const perKind = Object.fromEntries(
          file.devices.kinds.map(choice => [
            choice.kind,
            asked.filter(unit => unit.members.some(member => member.kind === choice.kind)).length,
          ]),
        );
        return [mode, {total: asked.length, perKind}];
      }),
    ) as Record<WizardMode, {total: number; perKind: Record<string, number>}>;
  }, [catalog, deferredKey]);

  const chosen = file?.devices.kinds ?? [];
  const deviceKinds = catalog.deviceKinds.filter(kind => kind.id !== INSTITUTION_KIND);
  const selected = new Set(file?.devices.catalogues ?? []);
  const unselected = catalog.catalogues.filter(entry => !selected.has(entry.id));

  return (
    <div className="wizard-devices">
      <p className="muted">
        Tick every kind of device this run covers. One policy archive is built per kind, and one more per department.
        Changing devices or the mode never deletes an answer.
      </p>
      <fieldset className="wizard-box">
        <legend>Device kinds</legend>
        <ul className="wizard-checks">
          {deviceKinds.map(kind => (
            <li key={kind.id}>
              <label className="wizard-check">
                <input
                  type="checkbox"
                  checked={chosen.some(choice => choice.kind === kind.id)}
                  onChange={event => toggleKind(kind.id, event.target.checked)}
                />
                {kind.label}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <InstitutionBlock
        catalog={catalog}
        file={file}
        choice={chosen.find(choice => choice.kind === INSTITUTION_KIND)}
        toggle={on => toggleKind(INSTITUTION_KIND, on)}
        change={patch => change(INSTITUTION_KIND, patch)}
      />

      {file &&
        chosen.map(choice => {
          const kind = index.kinds.get(choice.kind);
          if (!kind || kind.platform === '') return null;
          const benchmark = chosenBenchmark(kind, choice);
          const title = kind.benchmarks.find(entry => entry.id === benchmark)?.title;
          return (
            <fieldset className="wizard-box" key={choice.kind}>
              <legend>{kind.label}</legend>
              <div className="wizard-grid">
                <Field label="Policy name">
                  <input
                    value={choice.name ?? ''}
                    placeholder={kind.label}
                    onChange={event => change(choice.kind, {name: event.target.value || undefined})}
                  />
                </Field>
                <Field label="Newest OS version in the fleet">
                  <input
                    value={choice.osVersion?.newest ?? ''}
                    inputMode="decimal"
                    onChange={event => setVersion(choice, 'newest', event.target.value)}
                  />
                </Field>
                <Field label="Minimum OS version in the fleet">
                  <input
                    value={choice.osVersion?.minimum ?? ''}
                    inputMode="decimal"
                    onChange={event => setVersion(choice, 'minimum', event.target.value)}
                  />
                </Field>
                <Field label="Fleet size (devices)">
                  <input
                    type="number"
                    min={0}
                    value={choice.count ?? ''}
                    onChange={event =>
                      change(choice.kind, {count: event.target.value === '' ? undefined : Number(event.target.value)})
                    }
                  />
                </Field>
                <Field label="Use">
                  <select
                    value={choice.use ?? ''}
                    onChange={event =>
                      change(choice.kind, {use: (event.target.value || undefined) as WizardDeviceChoice['use']})
                    }
                  >
                    <option value="">Not stated</option>
                    {Object.entries(useLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <KindModeField choice={choice} change={patch => change(choice.kind, patch)} />
              </div>
              <p className="wizard-benchmark">
                {kind.benchmarks.length === 0
                  ? 'No CIS benchmark exists for this kind.'
                  : title
                    ? `CIS benchmark that applies: ${title}`
                    : 'No CIS benchmark matches this newest OS version.'}
              </p>
              {FACTS.some(fact => fact.platforms.includes(kind.platform)) && (
                <div className="wizard-grid">
                  {FACTS.filter(fact => fact.platforms.includes(kind.platform)).map(fact =>
                    fact.options ? (
                      <Field key={fact.key} label={fact.label}>
                        <select
                          value={String(choice.facts?.[fact.key] ?? '')}
                          onChange={event => setFact(choice, fact.key, event.target.value)}
                        >
                          <option value="">Not stated</option>
                          {fact.options.map(option => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : (
                      <label className="wizard-check" key={fact.key}>
                        <input
                          type="checkbox"
                          checked={choice.facts?.[fact.key] === true}
                          onChange={event => setFact(choice, fact.key, event.target.checked ? true : undefined)}
                        />
                        {fact.label}
                      </label>
                    ),
                  )}
                </div>
              )}
              <DepartmentsEditor choice={choice} label={kind.label} file={file} edit={edit} />
            </fieldset>
          );
        })}

      {file && (
        <>
          <fieldset className="wizard-box">
            <legend>The run</legend>
            <div className="wizard-grid">
              <Field label="Relution server release">
                <input readOnly value={file.devices.serverRelease} />
              </Field>
              <Field label="Protection need">
                <select
                  value={file.devices.protectionNeed}
                  onChange={event =>
                    editDevices(devices => ({...devices, protectionNeed: event.target.value as ProtectionNeed}))
                  }
                >
                  <option value="normal">Normal</option>
                  <option value="raised">Raised (also asks Level 2 and KANN items)</option>
                </select>
              </Field>
              <Field label="Protection level">
                <select
                  value={file.devices.protectionLevel}
                  onChange={event =>
                    editDevices(devices => ({...devices, protectionLevel: event.target.value as ProtectionLevel}))
                  }
                >
                  <option value="essential">Essential</option>
                  <option value="managed">Managed</option>
                  <option value="high">High</option>
                </select>
              </Field>
            </div>
            {file.devices.serverRelease !== catalog.serverRelease && (
              <p className="muted">The question catalogue was made for release {catalog.serverRelease}.</p>
            )}
          </fieldset>

          <fieldset className="wizard-box">
            <legend>Catalogues to answer, in your order</legend>
            <p className="muted">
              Where two sources contradict, the one higher in this list is recommended. Weights set how much each
              catalogue counts in the overall number; leave one empty for its default.
            </p>
            <ol className="wizard-catalogues">
              {file.devices.catalogues.map((id, position, all) => (
                <li key={id}>
                  <label className="wizard-check">
                    <input
                      type="checkbox"
                      checked
                      disabled={all.length === 1}
                      onChange={() => toggleCatalogue(id, false)}
                    />
                    {catalogueTitle(index, id)}
                  </label>
                  <button
                    aria-label={`Move ${catalogueTitle(index, id)} up`}
                    disabled={position === 0}
                    onClick={() => moveCatalogue(position, -1)}
                  >
                    Move up
                  </button>
                  <button
                    aria-label={`Move ${catalogueTitle(index, id)} down`}
                    disabled={position === all.length - 1}
                    onClick={() => moveCatalogue(position, 1)}
                  >
                    Move down
                  </button>
                  <Field label={`Weight of ${catalogueTitle(index, id)}`}>
                    <input
                      type="number"
                      min={0}
                      placeholder={String(DEFAULT_CATALOGUE_WEIGHTS[id])}
                      value={file.devices.weights?.[id] ?? ''}
                      onChange={event => setWeight(id, event.target.value)}
                    />
                  </Field>
                </li>
              ))}
            </ol>
            {unselected.length > 0 && (
              <ul className="wizard-checks">
                {unselected.map(entry => (
                  <li key={entry.id}>
                    <label className="wizard-check">
                      <input type="checkbox" checked={false} onChange={() => toggleCatalogue(entry.id, true)} />
                      {entry.title} (not answered)
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>

          <fieldset className="wizard-box">
            <legend>Mode</legend>
            <ul className="wizard-modes">
              {WIZARD_MODES.map(mode => (
                <li key={mode}>
                  <label className="wizard-check">
                    <input
                      type="radio"
                      name="wizard-mode"
                      checked={file.mode === mode}
                      onChange={() => edit(current => ({...current, mode}))}
                    />
                    <span>
                      <strong>{modeLabels[mode]}</strong>{' '}
                      {mode === 'quick'
                        ? 'asks only what cannot take a recommended answer'
                        : mode === 'normal'
                          ? 'also asks every linked item once'
                          : 'asks every item'}
                      <small>
                        {!counts
                          ? 'Choose a device kind to count questions.'
                          : deferredKey !== scopeKey
                            ? 'Counting…'
                            : `${counts[mode].total} questions: ` +
                              chosen
                                .map(
                                  choice =>
                                    `${choice.name || index.kinds.get(choice.kind)?.label} ${counts[mode].perKind[choice.kind]}`,
                                )
                                .join(', ')}
                      </small>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="muted">
              Items a mode does not ask take the recommended answer for the protection level; each is listed under the
              questions and can be answered by you.
            </p>
          </fieldset>
          <button className="primary" disabled={chosen.length === 0} onClick={() => setStep('Questions')}>
            Continue to questions
          </button>
        </>
      )}
    </div>
  );
}
