import {useDeferredValue, useMemo, useState} from 'react';
import {INSTITUTION_KIND, pickChoices} from 'rexp-studio/browser';
import type {QuestionUnit, UnitResponse} from 'rexp-studio/browser';
import {Alert, Field, Stamp} from './ui';
import {UnitPanel} from './WizardUnit';
import {
  answerLabel,
  catalogueTitle,
  currentAnswer,
  groupOf,
  hasDepartmentDifference,
  isDeviating,
  linkStateOf,
  recommendedAnswer,
  stricterValue,
  unitQuestion,
  unitRecords,
  type WizardContext,
  type WizardIndex,
} from './wizard-model';

const CHUNK = 150;
const FILTERS = [
  ['open', 'Open'],
  ['deviating', 'Deviating'],
  ['linked', 'Linked'],
  ['attestation', 'Attestation'],
] as const;
type FilterKey = (typeof FILTERS)[number][0];

function searchText(index: WizardIndex, unit: QuestionUnit): string {
  const bundle = unit.type === 'bundle' ? index.bundles.get(unit.id) : undefined;
  const parts: string[] = [unit.id, bundle?.question ?? ''];
  for (const record of unitRecords(index, unit)) {
    parts.push(record.item, record.ref, record.question, record.asks);
    for (const option of record.answers) for (const set of option.sets ?? []) parts.push(set.target);
  }
  return parts.join('\n').toLowerCase();
}

/** The recommended answer as a response; linked items whose sources differ without an order are left to the user. */
function recommendedResponse(ctx: WizardContext, unit: QuestionUnit): UnitResponse | undefined {
  const level = ctx.file.devices.protectionLevel;
  const records = unitRecords(ctx.index, unit);
  if (unit.type === 'bundle') {
    const answer = recommendedAnswer(ctx, unit);
    return answer === undefined ? undefined : {answer};
  }
  const first = records[0];
  if (!first) return undefined;
  if (unit.type === 'group') {
    const state = linkStateOf(records);
    if (state === 'contradict') {
      const pick = pickChoices(ctx.catalog, ctx.file, unit)[0]?.pick;
      return pick === undefined ? undefined : {pick};
    }
    if (state === 'differ') {
      const value = stricterValue(records);
      return value === undefined ? undefined : {value};
    }
  }
  const answer = first.recommended[level];
  const needsReason = first.answers.find(option => option.id === answer)?.needsReason === true;
  return {answer, ...(needsReason ? {reason: `Recommended for protection level ${level}`} : {})};
}

function UnitButtons({ctx, units}: {ctx: WizardContext; units: QuestionUnit[]}) {
  const {file, index} = ctx;
  return (
    <ul className="wizard-units">
      {units.map(unit => {
        const records = unitRecords(index, unit);
        const given = currentAnswer(file, unit)?.answer ?? recommendedAnswer(ctx, unit);
        return (
          <li key={unit.id}>
            <button aria-current={ctx.unitId === unit.id ? 'true' : undefined} onClick={() => ctx.openUnit(unit.id)}>
              <span className="wizard-unit-ref">{records[0]?.ref ?? 'Bundle'}</span>
              <span className="wizard-unit-question">{unitQuestion(index, unit)}</span>
              <span className="wizard-unit-stamps">
                {unit.asked ? (
                  unit.state === 'answered' ? (
                    <Stamp tone="ok">Answered</Stamp>
                  ) : (
                    <Stamp>Open</Stamp>
                  )
                ) : (
                  <Stamp>{given ? 'Default: ' + answerLabel(index, unit, given) : 'Default'}</Stamp>
                )}
                {hasDepartmentDifference(file, unit) && <Stamp tone="caution">Departments differ</Stamp>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function DefaultsGroup({ctx, title, units}: {ctx: WizardContext; title: string; units: QuestionUnit[]}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(CHUNK);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        {title}: {units.length} items
      </summary>
      {open && (
        <>
          <UnitButtons ctx={ctx} units={units.slice(0, shown)} />
          {units.length > shown && (
            <button onClick={() => setShown(count => count + CHUNK)}>
              Show more ({units.length - shown} not shown)
            </button>
          )}
        </>
      )}
    </details>
  );
}

export function WizardQuestions({ctx}: {ctx: WizardContext}) {
  const {file, index, units} = ctx;
  const [filters, setFilters] = useState<Record<FilterKey, boolean>>({
    open: false,
    deviating: false,
    linked: false,
    attestation: false,
  });
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState('');
  const [budget, setBudget] = useState(CHUNK);
  const [notice, setNotice] = useState<{text: string; failed: boolean}>();
  const query = useDeferredValue(search.trim().toLowerCase());

  const asked = useMemo(() => units.filter(unit => unit.asked), [units]);
  const unasked = useMemo(() => units.filter(unit => !unit.asked), [units]);
  const text = useMemo(() => new Map(units.map(unit => [unit.id, searchText(index, unit)])), [units, index]);
  // Catalogue, then section, both in the order the engine sorted them.
  const groups = useMemo(() => {
    const catalogues = new Map<string, Map<string, QuestionUnit[]>>();
    for (const unit of asked) {
      const sections = catalogues.get(groupOf(unit)) ?? new Map<string, QuestionUnit[]>();
      sections.set(unit.section, [...(sections.get(unit.section) ?? []), unit]);
      catalogues.set(groupOf(unit), sections);
    }
    // The institution questionnaire follows the device catalogues.
    const institution = catalogues.get(INSTITUTION_KIND);
    if (institution) {
      catalogues.delete(INSTITUTION_KIND);
      catalogues.set(INSTITUTION_KIND, institution);
    }
    return catalogues;
  }, [asked]);
  const defaultsByCatalogue = useMemo(() => {
    const byCatalogue = new Map<string, QuestionUnit[]>();
    for (const unit of unasked) byCatalogue.set(groupOf(unit), [...(byCatalogue.get(groupOf(unit)) ?? []), unit]);
    return byCatalogue;
  }, [unasked]);

  const visible = (unit: QuestionUnit) =>
    (!filters.open || unit.state === 'open') &&
    (!filters.deviating || isDeviating(file, unit)) &&
    (!filters.linked || unit.type === 'group') &&
    (!filters.attestation || index.records.get(unit.id)?.kind === 'attestation') &&
    (query === '' || text.get(unit.id)?.includes(query) === true);

  function answerSection(section: QuestionUnit[]) {
    const open = section.filter(unit => unit.state !== 'answered');
    const given = open.flatMap(unit => {
      const response = recommendedResponse(ctx, unit);
      return response ? [{unit, response}] : [];
    });
    const problem = ctx.answer(given);
    setNotice(
      problem
        ? {text: problem, failed: true}
        : {
            text:
              `Answered ${given.length} questions as recommended.` +
              (open.length > given.length ? ` ${open.length - given.length} need your choice of a value.` : ''),
            failed: false,
          },
    );
  }

  const selected =
    units.find(unit => unit.id === ctx.unitId) ?? units.find(unit => unit.members.some(m => m.item === ctx.unitId));
  let left = budget;
  let hidden = 0;
  const rendered = [...groups]
    .filter(([id]) => only === '' || only === id)
    .map(([id, sections]) => {
      const total = asked.filter(unit => groupOf(unit) === id).length;
      const answered = asked.filter(unit => groupOf(unit) === id && unit.state === 'answered').length;
      return (
        <section key={id} className="wizard-catalogue">
          <h3>
            {catalogueTitle(index, id)}{' '}
            <span className="wizard-progress">
              {answered} of {total} answered
            </span>
          </h3>
          <progress max={total} value={answered} aria-label={`${catalogueTitle(index, id)} progress`} />
          {[...sections].map(([name, section]) => {
            const shown = section.filter(visible);
            const slice = shown.slice(0, Math.max(left, 0));
            left -= slice.length;
            hidden += shown.length - slice.length;
            if (shown.length === 0) return null;
            const openCount = section.filter(unit => unit.state !== 'answered').length;
            return (
              <div key={name} className="wizard-section">
                <div className="wizard-section-head">
                  <h4>{name}</h4>
                  <button disabled={openCount === 0} onClick={() => answerSection(section)}>
                    Answer all open items in this section as recommended ({openCount})
                  </button>
                </div>
                <UnitButtons ctx={ctx} units={slice} />
              </div>
            );
          })}
        </section>
      );
    });

  return (
    <div className="wizard-questions">
      <div className="wizard-list">
        <p className="muted">
          {asked.length} questions in {file.mode} mode. {unasked.length} items take the recommended answer.
        </p>
        <div className="wizard-filters">
          <Field label="Search question, setting or item id">
            <input
              type="search"
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setBudget(CHUNK);
              }}
            />
          </Field>
          <Field label="Catalogue">
            <select value={only} onChange={event => setOnly(event.target.value)}>
              <option value="">All catalogues</option>
              {[...file.devices.catalogues, ...(groups.has(INSTITUTION_KIND) ? [INSTITUTION_KIND] : [])].map(id => (
                <option key={id} value={id}>
                  {catalogueTitle(index, id)}
                </option>
              ))}
            </select>
          </Field>
          <fieldset className="wizard-checks-row">
            <legend>Show only</legend>
            {FILTERS.map(([key, label]) => (
              <label className="wizard-check" key={key}>
                <input
                  type="checkbox"
                  checked={filters[key]}
                  onChange={event => {
                    setFilters({...filters, [key]: event.target.checked});
                    setBudget(CHUNK);
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
        {notice?.failed && <Alert>{notice.text}</Alert>}
        {notice && !notice.failed && <p role="status">{notice.text}</p>}
        {asked.length === 0 && <p className="muted">This mode asks nothing for the chosen devices.</p>}
        {rendered}
        {hidden > 0 && (
          <button onClick={() => setBudget(count => count + CHUNK)}>Show more ({hidden} not shown)</button>
        )}
        {unasked.length > 0 && file.mode !== 'detailed' && (
          <section className="wizard-defaults">
            <h3>Answers given by default</h3>
            <p className="muted">
              {file.mode === 'quick' ? 'Quick' : 'Normal'} mode does not ask these. Each takes the recommended answer
              for the protection level; open one to answer it yourself.
            </p>
            {[...defaultsByCatalogue]
              .filter(([id]) => only === '' || only === id)
              .map(([id, list]) => (
                <DefaultsGroup key={id} ctx={ctx} title={catalogueTitle(index, id)} units={list} />
              ))}
          </section>
        )}
      </div>
      <aside className="wizard-detail" aria-label="Question">
        {selected ? (
          <UnitPanel key={selected.id} ctx={ctx} unit={selected} />
        ) : (
          <p className="muted">Choose a question from the list.</p>
        )}
      </aside>
    </div>
  );
}
