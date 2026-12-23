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
  QUESTION_HEADING_ID,
  buildIndex,
  loadCatalog,
  readStep,
  writeStep,
  wizardSteps,
  type BuildState,
  type WizardContext,
  type WizardStep,
} from './wizard-model';
import './wizard.css';
import {mayLeaveAnswer} from './unsaved-answers';

interface Props {
  project: Project;
  update: (change: (project: Project) => Project) => void;
  flush: () => Promise<Project | undefined>;
  exclusive: WizardContext['exclusive'];
  reloadWorkspace: (view: Section) => void;
  c?: EditorController;
}

export function Wizard({project, update, flush, exclusive, reloadWorkspace, c}: Props) {
  const [catalog, setCatalog] = useState<QuestionCatalog>();
  const [error, setError] = useState('');
  const [step, setStepState] = useState<WizardStep>(readStep);
  const [unitId, setUnitId] = useState<string>();
  // Counts openings, so that opening the same question again moves the focus again.
  const [opened, setOpened] = useState(0);
  const [build, setBuildState] = useState<BuildState>({busy: false, error: ''});
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const openedBefore = useRef(0);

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
    const question = opened !== openedBefore.current ? document.getElementById(QUESTION_HEADING_ID) : null;
    openedBefore.current = opened;
    if (question) question.focus();
    else if (!first.current) heading.current?.focus({preventScroll: true});
    first.current = false;
  }, [step, opened]);
  // A build belongs to one project; do not show it on another.
  useEffect(() => setBuildState({busy: false, error: ''}), [project.id]);

  const index = useMemo(() => (catalog ? buildIndex(catalog) : undefined), [catalog]);
  const file = project.wizard;
  const needUnits = step === 'Questions' || step === 'Build';
  // Units depend on the answers, so this runs once per answers-file change and only on the screens that list them.
  const units = useMemo(
    () => (catalog && file && needUnits ? questionUnits(catalog, file) : []),
    [catalog, file, needUnits],
  );

  function setStep(next: WizardStep) {
    if (next !== step && !mayLeaveAnswer()) return;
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
    answer(unit, response) {
      try {
        const next = answerUnit(catalog, file, unit, response);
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
    exclusive,
    unitId,
    openUnit(id, to = step) {
      if (id !== unitId && !mayLeaveAnswer()) return;
      setUnitId(id);
      setOpened(count => count + 1);
      if (to !== step) setStep(to);
    },
    backToList() {
      // A filter or a closed group can hide the question; the list itself is always there.
      const question = document.querySelector<HTMLElement>('.wizard-units [aria-current="true"]');
      (question ?? document.querySelector<HTMLElement>('.wizard-list'))?.focus();
    },
    setStep,
    build,
    setBuild: change => setBuildState(current => ({...current, ...change})),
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
