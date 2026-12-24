import {useDeferredValue, useMemo, useState} from 'react';
import {INSTITUTION_KIND} from 'rexp-studio/browser';
import type {QuestionUnit} from 'rexp-studio/browser';
import {Alert, Field, Stamp} from './ui';
import {UnitPanel} from './WizardUnit';
import {answerAsRecommended, itemCount, unansweredMembers} from './wizard-answers';
import {
  answerLabel,
  catalogueTitle,
  currentAnswer,
  groupOf,
  hasDepartmentDifference,
  isDeviating,
  recommendedAnswer,
  unitQuestion,
  unitRecords,
  type WizardContext,
  type WizardIndex,
} from './wizard-model';
import {hasUnsavedAnswer} from './unsaved-answers';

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

function UnitStamp({ctx, unit}: {ctx: WizardContext; unit: QuestionUnit}) {
  const {file, index} = ctx;
  if (unit.state === 'open') return <Stamp>{unit.asked ? 'Open' : 'Later'}</Stamp>;
  if (unit.state === 'answered') return <Stamp tone="ok">Answered</Stamp>;
  const current = currentAnswer(file, unit);
  const answer = current?.answer ?? recommendedAnswer(ctx, unit);
  const own = current?.by === 'user';
  if (answer === undefined) return <Stamp>Default</Stamp>;
  return (
    <Stamp
      tone={own ? 'ok' : undefined}
    >{`${own ? 'Your answer' : 'Default'}: ${answerLabel(index, unit, answer)}`}</Stamp>
  );
}

function UnitButtons({ctx, units}: {ctx: WizardContext; units: QuestionUnit[]}) {
  const {file, index} = ctx;
  return (
    <ul className="wizard-units">
      {units.map(unit => {
        const records = unitRecords(index, unit);
        return (
          <li key={unit.id}>
            <button aria-current={ctx.unitId === unit.id ? 'true' : undefined} onClick={() => ctx.openUnit(unit.id)}>
              <span className="wizard-unit-ref">{records[0]?.ref ?? 'Bundle'}</span>
              <span className="wizard-unit-question">{unitQuestion(index, unit)}</span>
              <span className="wizard-unit-stamps">
                <UnitStamp ctx={ctx} unit={unit} />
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
        {title}: {itemCount(units)} items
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
  // An open question shows the answer a bulk run gave it.
  const [bulkRuns, setBulkRuns] = useState(0);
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
    try {
      const {file: next, answered, left} = answerAsRecommended(ctx, section);
      ctx.edit(() => next);
      if (!hasUnsavedAnswer()) setBulkRuns(count => count + 1);
      const rest = left > 0 ? ` ${left} need your choice of a value.` : '';
      setNotice({text: `Answered ${answered} questions as recommended. Your own answers stay.${rest}`, failed: false});
    } catch (cause) {
      setNotice({text: cause instanceof Error ? cause.message : String(cause), failed: true});
    }
  }

  // A bundle belongs to one mode; in another mode its first item leads to the question.
  const wanted = ctx.unitId === undefined ? [] : [ctx.unitId, ...(index.bundles.get(ctx.unitId)?.items ?? [])];
  const selected =
    units.find(unit => unit.id === ctx.unitId) ??
    units.find(unit => unit.members.some(member => wanted.includes(member.item)));
  // The panel can show the group or bundle that holds the wanted item, so the list marks that one.
  const listed = {...ctx, unitId: selected?.id};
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
            const openCount = section.filter(unit => unansweredMembers(file, unit).length > 0).length;
            return (
              <div key={name} className="wizard-section">
                <div className="wizard-section-head">
                  <h4>{name}</h4>
                  <button className="quiet" disabled={openCount === 0} onClick={() => answerSection(section)}>
                    Answer all open items in this section as recommended ({openCount})
                  </button>
                </div>
                <UnitButtons ctx={listed} units={slice} />
              </div>
            );
          })}
        </section>
      );
    });

  return (
    <div className="wizard-questions">
      <div className="wizard-list" tabIndex={-1}>
        <p className="muted">
          {asked.length} questions in {file.mode} mode. {itemCount(unasked)} items take the recommended answer.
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
        {unasked.length > 0 && (
          <section className="wizard-defaults">
            <h3>Answers given by default</h3>
            <p className="muted">
              The chosen mode does not ask these. Each takes the recommended answer for the protection level; open one
              to answer it yourself. Search and filters apply here too.
            </p>
            {[...defaultsByCatalogue]
              .filter(([id]) => only === '' || only === id)
              .map(([id, list]) => ({id, list: list.filter(visible)}))
              .filter(({list}) => list.length > 0)
              .map(({id, list}) => (
                <DefaultsGroup key={id} ctx={listed} title={catalogueTitle(index, id)} units={list} />
              ))}
          </section>
        )}
      </div>
      <aside className="wizard-detail" aria-label="Question">
        {selected ? (
          <UnitPanel key={`${selected.id} ${bulkRuns}`} ctx={ctx} unit={selected} />
        ) : (
          <p className="muted">Choose a question from the list.</p>
        )}
      </aside>
    </div>
  );
}
