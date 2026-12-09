import {useEffect, useMemo, useRef, useState} from 'react';
import {
  answerForDepartment,
  answerUnit,
  questionUnits,
  type QuestionCatalog,
  type WizardAnswersFile,
} from 'rexp-studio/browser';
import type {EditorController, Project, Section} from './types';
import {Alert, Empty} from './ui';
import {WizardDevices} from './WizardDevices';
import {WizardQuestions} from './WizardQuestions';
import {WizardBuild} from './WizardBuild';
import {WizardScoreStep} from './WizardScore';
import {
  buildIndex,
  loadCatalog,
  readStep,
  writeStep,
  wizardSteps,
  type BuildResult,
  type WizardContext,
  type WizardStep,
} from './wizard-model';
import './wizard.css';

interface Props {
  project: Project;
  update: (change: (project: Project) => Project) => void;
  flush: () => Promise<Project | undefined>;
  refreshSaved: () => Promise<void>;
  reloadWorkspace: (view: Section) => void;
  c?: EditorController;
}

export function Wizard({project, update, flush, refreshSaved, reloadWorkspace, c}: Props) {
  const [catalog, setCatalog] = useState<QuestionCatalog>();
  const [error, setError] = useState('');
  const [step, setStepState] = useState<WizardStep>(readStep);
  const [unitId, setUnitId] = useState<string>();
  const [built, setBuilt] = useState<BuildResult>();
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  function load() {
    setError('');
    loadCatalog().then(setCatalog, cause => setError(String(cause)));
  }
  useEffect(load, []);
  useEffect(() => {
    const handler = () => setStepState(readStep());
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus({preventScroll: true});
  }, [step]);
  // A build belongs to one project; do not show it on another.
  useEffect(() => setBuilt(undefined), [project.id]);

  const index = useMemo(() => (catalog ? buildIndex(catalog) : undefined), [catalog]);
  const file = project.wizard;
  const needUnits = step === 'Questions' || step === 'Build';
  // Units depend on the answers, so this runs once per answers-file change and only on the screens that list them.
  const units = useMemo(
    () => (catalog && file && needUnits ? questionUnits(catalog, file) : []),
    [catalog, file, needUnits],
  );

  function setStep(next: WizardStep) {
    writeStep(next);
    setStepState(next);
  }
  function edit(change: (file: WizardAnswersFile) => WizardAnswersFile) {
    update(current => (current.wizard ? {...current, wizard: change(current.wizard)} : current));
  }

  if (error)
    return (
      <div className="page-body wizard">
        <Alert>{error}</Alert>
        <button onClick={load}>Try again</button>
      </div>
    );
  if (!catalog || !index)
    return (
      <p className="page-body" role="status">
        Loading the question catalogue…
      </p>
    );

  const context: WizardContext | undefined = file && {
    project,
    catalog,
    index,
    file,
    units,
    c,
    edit,
    answer(given) {
      try {
        const next = given.reduce((current, entry) => answerUnit(catalog, current, entry.unit, entry.response), file);
        edit(() => next);
        return undefined;
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause);
      }
    },
    answerDepartment(kind, department, item, given) {
      try {
        const next = answerForDepartment(catalog, file, kind, department, item, given);
        edit(() => next);
        return undefined;
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause);
      }
    },
    verify(kind, item, mark) {
      edit(current => {
        const {[kind]: ofKind = {}, ...others} = current.verified ?? {};
        const {[item]: _removed, ...kept} = ofKind;
        const items = mark ? {...kept, [item]: mark} : kept;
        const verified = Object.keys(items).length > 0 ? {...others, [kind]: items} : others;
        const {verified: _previous, ...rest} = current;
        return Object.keys(verified).length > 0 ? {...rest, verified} : rest;
      });
    },
    flush,
    refreshSaved,
    unitId,
    openUnit(id, to) {
      setUnitId(id);
      if (to) setStep(to);
    },
    setStep,
    built,
    setBuilt,
    reloadWorkspace,
  };

  return (
    <div className="page-body wizard">
      <nav aria-label="Wizard steps" className="wizard-steps">
        <ol>
          {wizardSteps.map((name, position) => (
            <li key={name}>
              <button
                aria-current={step === name ? 'step' : undefined}
                disabled={name !== 'Devices' && !file}
                onClick={() => setStep(name)}
              >
                <span className="wizard-step-no">{position + 1}</span>
                {name}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <h2 ref={heading} tabIndex={-1} className="wizard-step-title">
        {step}
      </h2>
      {step === 'Devices' ? (
        <WizardDevices project={project} catalog={catalog} index={index} update={update} setStep={setStep} />
      ) : !context ? (
        <Empty title="Choose devices first">
          <button className="primary" onClick={() => setStep('Devices')}>
            Go to devices
          </button>
        </Empty>
      ) : step === 'Questions' ? (
        <WizardQuestions ctx={context} />
      ) : step === 'Build' ? (
        <WizardBuild ctx={context} />
      ) : (
        <WizardScoreStep ctx={context} />
      )}
    </div>
  );
}
