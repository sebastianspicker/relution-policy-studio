import {useEffect, useState} from 'react';
import {INSTITUTION_KIND, MANDATORY_UNMET_CAP, scoreGap} from 'rexp-studio/browser';
import type {ScoreCell, WizardScore} from 'rexp-studio/browser';
import {request} from './api';
import {Alert, Stamp} from './ui';
import {
  catalogueTitle,
  isStale,
  percent,
  points,
  questionOfId,
  rowLabel,
  type ScoreResponse,
  type WizardContext,
} from './wizard-model';

const STRENGTHS = [
  ['mandatory', 'Mandatory'],
  ['standard', 'Standard'],
  ['optional', 'Optional'],
] as const;

function CellDetail({cell, title, marks}: {cell: ScoreCell; title: string; marks: boolean}) {
  return (
    <section className="wizard-cell" aria-label={title}>
      <h4>{title}</h4>
      <table>
        <thead>
          <tr>
            <th scope="col">Strength</th>
            <th scope="col" className="numeric">
              Points
            </th>
            <th scope="col" className="numeric">
              Items
            </th>
          </tr>
        </thead>
        <tbody>
          {STRENGTHS.map(([key, label]) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td className="numeric">{points(cell.byStrength[key].points)}</td>
              <td className="numeric">{cell.byStrength[key].applicable}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="wizard-facts">
        <dt>Built</dt>
        <dd>{points(cell.builtPoints)} points rest on the built file</dd>
        <dt>Attested</dt>
        <dd>{points(cell.attestedPoints)} points rest on your word</dd>
        {marks && (
          <>
            <dt>Verified</dt>
            <dd>
              {points(cell.verifiedPoints)} points are verified on a device; {cell.checksFailed} device checks failed
            </dd>
          </>
        )}
        <dt>Open</dt>
        <dd>
          {cell.open.unanswered} unanswered, {cell.open.cannotBuild} cannot be built yet
        </dd>
        <dt>Defaults</dt>
        <dd>
          {cell.defaults.answers} answers by default, costing {points(cell.defaults.pointsLost)} points
        </dd>
      </dl>
    </section>
  );
}

function InstitutionBlock({
  ctx,
  score,
  itemName,
}: {
  ctx: WizardContext;
  score: WizardScore;
  itemName: (id: string) => string;
}) {
  const cell = score.cells[INSTITUTION_KIND]?.total;
  if (!cell || !ctx.file.devices.kinds.some(choice => choice.kind === INSTITUTION_KIND)) return null;
  const unmet = score.overall[INSTITUTION_KIND]?.mandatoryUnmet ?? [];
  const list = (
    <ul>
      {unmet.map(item => (
        <li key={item}>{itemName(item)}</li>
      ))}
    </ul>
  );
  return (
    <section className="wizard-cell" aria-label="Institution questionnaire">
      <h3>Institution questionnaire</h3>
      <dl className="wizard-facts">
        <dt>Compliance</dt>
        <dd>
          {percent(cell.compliance)} of {cell.applicable} items
        </dd>
        <dt>Answered by you</dt>
        <dd>
          {score.institutionAnswered.answered} of {score.institutionAnswered.total}
        </dd>
        <dt>Mandatory items not met</dt>
        <dd>
          {unmet.length === 0 ? (
            'None'
          ) : unmet.length > 10 ? (
            <details>
              <summary>{unmet.length} items</summary>
              {list}
            </details>
          ) : (
            list
          )}
        </dd>
      </dl>
    </section>
  );
}

function GrundschutzBlock({score}: {score: WizardScore}) {
  const rows = [
    ['Devices', score.grundschutz.device],
    ['Organization', score.grundschutz.organization],
    ['Whole', score.grundschutz.whole],
  ] as const;
  if (rows.every(([, cell]) => cell.applicable === 0)) return null;
  return (
    <section>
      <h3>Grundschutz++ over the whole catalogue</h3>
      <ul className="wizard-overall">
        {rows.map(([label, cell]) => (
          <li key={label}>
            <strong>{label}</strong>: {percent(cell.compliance)} of {cell.applicable} items
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Shown only while it applies: what keeps the number below the answers that were given, with this run's counts. */
function GapNote({score}: {score: WizardScore}) {
  const gap = scoreGap(score);
  if (!gap) return null;
  return (
    <section className="wizard-cell" aria-label="Why the score may be lower than you expect">
      <h3>Why the score may be lower than you expect</h3>
      <p>The score counts what the built policy files set, not what was answered.</p>
      <ul>
        {gap.cannotBuild > 0 && (
          <li>
            <strong>
              {gap.cannotBuild} of {gap.applicable} items count nothing although they were answered “comply”.
            </strong>{' '}
            The studio has no confirmed Relution setting for them yet, so nothing was built for them. That is a gap in
            the studio’s catalogue, not in your answers. The build lists these items in <code>tasks.json</code>.
          </li>
        )}
        {gap.metByDefault > 0 && (
          <li>
            <strong>{gap.metByDefault} items count half.</strong> The system’s own default is what the source asks, but
            the policy does not set it, so someone with local administrator rights can change it.
          </li>
        )}
        {gap.capped && (
          <li>
            <strong>The overall number is capped at {percent(MANDATORY_UNMET_CAP)}</strong> while a mandatory item is
            not met. The items are named under “Overall number”.
          </li>
        )}
        {gap.decided + gap.unanswered > 0 && (
          <li>
            For comparison, your own decisions: {gap.decided} items were decided otherwise or are planned or not in
            place, and {gap.unanswered} are unanswered.
          </li>
        )}
      </ul>
      {gap.cannotBuild + gap.metByDefault > 0 && (
        <p>
          With those settings built and set, the same answers would reach {percent(gap.reachable)} in total instead of{' '}
          {percent(gap.compliance)}.
        </p>
      )}
    </section>
  );
}

function ScoreView({ctx, score}: {ctx: WizardContext; score: WizardScore}) {
  const {index} = ctx;
  const [picked, setPicked] = useState<{kind: string; column: string}>();
  // One row per device kind or department; the institution has a block of its own.
  const kinds = Object.keys(score.cells).filter(kind => kind !== 'total' && kind !== INSTITUTION_KIND);
  const marks = Object.keys(ctx.file.verified ?? {}).length > 0;
  const columns = Object.keys(score.cells[kinds[0] ?? 'total'] ?? {}).filter(id => id !== 'total');
  const cellOf = (kind: string, column: string) => score.cells[kind]?.[column];
  const shown = picked && cellOf(picked.kind, picked.column);
  const name = (id: string) => (id === 'total' ? 'Total' : catalogueTitle(index, id));
  const itemName = (id: string) => {
    const record = index.records.get(id);
    return record ? `${catalogueTitle(index, record.catalogue)} ${record.ref}: ${record.question}` : id;
  };

  return (
    <>
      <p className="wizard-note">{score.note}</p>
      <div className="wizard-table-scroll">
        <table className="wizard-score">
          <caption>Compliance by device kind and catalogue. Choose a figure for its details.</caption>
          <thead>
            <tr>
              <th scope="col">Device kind</th>
              {[...columns, 'total'].map(id => (
                <th scope="col" key={id} className="numeric">
                  {name(id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...kinds, ...(score.cells.total ? ['total'] : [])].map(kind => (
              <tr key={kind}>
                <th scope="row">{kind === 'total' ? 'Total' : rowLabel(ctx, kind)}</th>
                {[...columns, 'total'].map(id => {
                  const cell = cellOf(kind, id);
                  return (
                    <td key={id} className="numeric">
                      {cell ? (
                        <button
                          className="row-button"
                          aria-pressed={picked?.kind === kind && picked.column === id}
                          aria-label={`${kind === 'total' ? 'Total' : rowLabel(ctx, kind)}, ${name(id)}: ${percent(cell.compliance)}`}
                          onClick={() => setPicked({kind, column: id})}
                        >
                          {percent(cell.compliance)}
                        </button>
                      ) : (
                        '–'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked && shown && (
        <CellDetail
          cell={shown}
          marks={marks}
          title={`${picked.kind === 'total' ? 'Total' : rowLabel(ctx, picked.kind)} · ${name(picked.column)}`}
        />
      )}

      <GapNote score={score} />
      <InstitutionBlock ctx={ctx} score={score} itemName={itemName} />
      <GrundschutzBlock score={score} />

      <h3>Overall number</h3>
      <ul className="wizard-overall">
        {kinds.map(kind => {
          const entry = score.overall[kind];
          return (
            <li key={kind}>
              <strong>{rowLabel(ctx, kind)}</strong>: {percent(entry?.value)}{' '}
              {entry?.capped && <Stamp tone="caution">Capped: a mandatory item is not met</Stamp>}
              {entry && entry.mandatoryUnmet.length > 0 && (
                <details open={entry.mandatoryUnmet.length <= 5}>
                  <summary>{entry.mandatoryUnmet.length} mandatory items not met</summary>
                  <ul>
                    {entry.mandatoryUnmet.map(item => (
                      <li key={item}>{itemName(item)}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
        <li>
          <strong>The run</strong>: {percent(score.run.value)}{' '}
          {score.run.capped && <Stamp tone="caution">Capped: a mandatory item is not met</Stamp>}
        </li>
      </ul>
      <p className="muted">
        {score.answers.user} answers from you, {score.answers.default} by default.
      </p>

      <h3>Ten answers that cost the most points</h3>
      {score.costliest.length === 0 ? (
        <p className="muted">No answer cost points.</p>
      ) : (
        <ol className="wizard-costliest">
          {score.costliest.map(entry => (
            <li key={entry.kind + entry.unit}>
              <span>
                {points(entry.pointsLost)} points · {rowLabel(ctx, entry.kind)} ·{' '}
                {entry.by === 'default' ? 'default' : 'your answer'}
                <small>
                  {questionOfId(index, entry.unit)} · {entry.items.length} items
                </small>
              </span>
              <button className="row-button" onClick={() => ctx.openUnit(entry.unit, 'Questions')}>
                Open this question
              </button>
            </li>
          ))}
        </ol>
      )}

      <details>
        <summary>Catalogue digests</summary>
        <dl className="wizard-facts">
          {Object.entries(score.catalogDigests).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>
                <code>{value}</code>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}

export function WizardScoreStep({ctx}: {ctx: WizardContext}) {
  const {project, file} = ctx;
  const {built} = ctx.build;
  const [data, setData] = useState<ScoreResponse>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // The server scores the saved project, so save first; a new revision (after a build) scores again.
  useEffect(() => {
    let current = true;
    setLoading(true);
    ctx
      .flush()
      .then(() => request<ScoreResponse>('/api/wizard/score?projectId=' + encodeURIComponent(project.id)))
      .then(
        result => current && (setData(result), setError('')),
        cause => current && setError(cause instanceof Error ? cause.message : String(cause)),
      )
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [project.id, project.revision]);

  const score = data ? data.score : (built?.score ?? null);
  return (
    <div className="wizard-scoreboard">
      {loading && <p role="status">Reading the score…</p>}
      {error && <Alert>{error}</Alert>}
      {data?.notices.map(notice => (
        <Alert key={notice}>{notice}</Alert>
      ))}
      {score && (!built || isStale(built, file)) && (
        <p>
          {built ? 'The answers changed after the last build.' : 'Nothing has been built in this session.'} This score
          shows what a build with the current answers would hold.
        </p>
      )}
      {score && <ScoreView ctx={ctx} score={score} />}
      {data && !score && (
        <>
          <p>There is no score yet.</p>
          {data.open.length > 0 && <p>{data.open.length} items are still open.</p>}
          {data.problems.length > 0 && (
            <>
              <h3>Problems</h3>
              <ul className="wizard-problems">
                {data.problems.map(problem => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </>
          )}
          {data.conflicts.length > 0 && (
            <>
              <h3>Conflicts</h3>
              <ul className="wizard-problems">
                {data.conflicts.map(conflict => (
                  <li key={conflict.kind + conflict.field + conflict.items.join()}>
                    {rowLabel(ctx, conflict.kind)}: {conflict.items[0]} and {conflict.items[1]} write different values
                    to <code>{conflict.field}</code> ({JSON.stringify(conflict.values[0])} and{' '}
                    {JSON.stringify(conflict.values[1])}).
                  </li>
                ))}
              </ul>
            </>
          )}
          {data.errors.length > 0 && (
            <>
              <h3>Errors</h3>
              <ul className="wizard-problems">
                {data.errors.map(message => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </>
          )}
          <button onClick={() => ctx.setStep('Build')}>Go to build</button>
        </>
      )}
    </div>
  );
}
