/** Score of a run: per device kind and catalogue, an overall number per kind, and the answers that cost the most. */
import {
  DEFAULT_CATALOGUE_WEIGHTS,
  INSTITUTION_KIND,
  MANDATORY_UNMET_CAP,
  scoreRowKey,
  type ItemVerdict,
  type QuestionCatalog,
  type QuestionStrength,
  type ScoreCell,
  type WizardAnswersFile,
  type WizardCatalogueId,
  type WizardScore,
  type WizardVerdict,
} from "./question-contracts.js";
import { effectiveAnswer } from "./question-session.js";

type StrengthClass = "mandatory" | "standard" | "optional";
const STRENGTH_CLASS: Readonly<Record<QuestionStrength, StrengthClass>> = { must: "mandatory", should: "standard", "level-1": "standard", vendor: "standard", may: "optional", "level-2": "optional" };

function cellOf(verdicts: readonly ItemVerdict[]): ScoreCell {
  const counted = verdicts.filter((entry) => entry.verdict !== "not-applicable");
  const points = counted.reduce((sum, entry) => sum + entry.points, 0);
  const byVerdict: Partial<Record<WizardVerdict, number>> = {};
  const byStrength: Record<StrengthClass, { applicable: number; points: number }> = { mandatory: { applicable: 0, points: 0 }, standard: { applicable: 0, points: 0 }, optional: { applicable: 0, points: 0 } };
  for (const entry of counted) {
    byVerdict[entry.verdict] = (byVerdict[entry.verdict] ?? 0) + 1;
    const bucket = byStrength[STRENGTH_CLASS[entry.strength]];
    bucket.applicable += 1; bucket.points += entry.points;
  }
  const defaults = counted.filter((entry) => entry.by === "default");
  const sum = (verdicts: readonly WizardVerdict[]): number => counted.filter((entry) => verdicts.includes(entry.verdict)).reduce((total, entry) => total + entry.points, 0);
  const verified = counted.filter((entry) => entry.verified === "pass" && (entry.verdict === "met" || entry.verdict === "met-by-default"));
  return {
    applicable: counted.length, points, compliance: counted.length === 0 ? null : points / counted.length, byVerdict, byStrength,
    builtPoints: sum(["met", "met-by-default"]), attestedPoints: sum(["attested"]),
    verifiedPoints: verified.reduce((total, entry) => total + entry.points, 0), checksFailed: verdicts.filter((entry) => entry.verified === "fail").length,
    defaults: { answers: defaults.length, pointsLost: defaults.reduce((total, entry) => total + 1 - entry.points, 0) },
    open: { unanswered: byVerdict.unanswered ?? 0, cannotBuild: byVerdict["cannot-build"] ?? 0 },
  };
}

function weightedMean(values: readonly { readonly value: number | null; readonly weight: number }[]): number | null {
  const used = values.filter((entry): entry is { value: number; weight: number } => entry.value !== null && entry.weight > 0);
  const total = used.reduce((sum, entry) => sum + entry.weight, 0);
  return total === 0 ? null : used.reduce((sum, entry) => sum + entry.value * entry.weight, 0) / total;
}

/** Pure function of the verdicts; the answers file gives weights, fleet sizes and the unit (`via`) of each answer. The catalogue only counts the institution's records. */
export function computeScore(file: WizardAnswersFile, verdicts: readonly ItemVerdict[], catalog?: QuestionCatalog): WizardScore {
  const catalogues = file.devices.catalogues;
  // A row per kind, or per department of a kind with departments. The institution has its own row and number but is no device: it stays out of the total row and the run.
  const choices = file.devices.kinds.filter((choice, index) => file.devices.kinds.findIndex((other) => other.kind === choice.kind) === index);
  const rowsOf = (choice: (typeof choices)[number]): { key: string; weight: number }[] => (choice.departments ?? []).length === 0
    ? [{ key: choice.kind, weight: choice.count ?? 1 }] : choice.departments!.map((department) => ({ key: scoreRowKey(choice.kind, department.id), weight: department.count ?? 1 }));
  const kinds = choices.flatMap((choice) => rowsOf(choice).map((row) => row.key));
  const deviceKinds = choices.filter((choice) => choice.kind !== INSTITUTION_KIND).flatMap((choice) => rowsOf(choice).map((row) => row.key));
  const weightOf = new Map(choices.flatMap((choice) => rowsOf(choice).map((row) => [row.key, row.weight] as const)));
  const rowOf = (entry: ItemVerdict): string => scoreRowKey(entry.kind, entry.department);
  const weights: Readonly<Record<WizardCatalogueId, number>> = { ...DEFAULT_CATALOGUE_WEIGHTS, ...file.devices.weights };
  const cells: Record<string, Record<string, ScoreCell>> = {};
  const forKinds = (selected: readonly string[], catalogue?: WizardCatalogueId): ItemVerdict[] => verdicts.filter((entry) => selected.includes(rowOf(entry)) && (catalogue === undefined || entry.catalogue === catalogue));
  for (const kind of [...kinds, "total"]) {
    const selected = kind === "total" ? deviceKinds : [kind];
    cells[kind] = { ...Object.fromEntries(catalogues.map((id) => [id, cellOf(forKinds(selected, id))])), total: cellOf(forKinds(selected)) };
  }
  const overall: Record<string, WizardScore["overall"][string]> = {};
  for (const kind of kinds) {
    const raw = weightedMean(catalogues.map((id) => ({ value: cells[kind]![id]!.compliance, weight: weights[id] })));
    const mandatoryUnmet = [...new Set(forKinds([kind]).filter((entry) => entry.strength === "must" && entry.verdict !== "not-applicable" && entry.points < 1).map((entry) => entry.item))];
    const capped = raw !== null && mandatoryUnmet.length > 0 && raw > MANDATORY_UNMET_CAP;
    overall[kind] = { value: capped ? MANDATORY_UNMET_CAP : raw, capped, mandatoryUnmet };
  }
  const run = {
    value: weightedMean(deviceKinds.map((kind) => ({ value: overall[kind]!.value, weight: weightOf.get(kind) ?? 1 }))),
    capped: deviceKinds.some((kind) => overall[kind]!.capped),
  };
  const answered = verdicts.filter((entry) => entry.by !== undefined && entry.verdict !== "not-applicable");
  // One answer counts once, not once per department that follows it; a department's own answer counts for that department.
  const answerCount = (by: "user" | "default"): number => new Set(answered.filter((entry) => entry.by === by)
    .map((entry) => `${entry.kind}\u0000${entry.item}\u0000${entry.department !== undefined && file.departmentAnswers?.[entry.kind]?.[entry.department]?.[entry.item] !== undefined ? entry.department : ""}`)).size;
  const groups = new Map<string, { unit: string; kind: string; pointsLost: number; by: "user" | "default"; items: string[] }>();
  for (const entry of answered) {
    const unit = effectiveAnswer(file, entry.kind, entry.department, entry.item)?.via ?? entry.item;
    const group = groups.get(`${rowOf(entry)}\u0000${unit}`) ?? { unit, kind: rowOf(entry), pointsLost: 0, by: entry.by!, items: [] };
    group.pointsLost += 1 - entry.points; group.items.push(entry.item);
    if (entry.by === "default") group.by = "default";
    groups.set(`${rowOf(entry)}\u0000${unit}`, group);
  }
  const costliest = [...groups.values()].filter((group) => group.pointsLost > 0)
    .sort((a, b) => Number(b.by === "default") - Number(a.by === "default") || b.pointsLost - a.pointsLost || (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0)).slice(0, 10);
  return {
    catalogDigests: catalog?.digests ?? file.catalogDigests,
    note: "This score describes the built policy files, not a device.",
    cells, overall, run,
    grundschutz: { device: cellOf(forKinds(deviceKinds, "gspp")), organization: cellOf(forKinds(kinds.filter((row) => !deviceKinds.includes(row)), "gspp")), whole: cellOf(forKinds(kinds, "gspp")) },
    institutionAnswered: {
      answered: Object.values(file.answers[INSTITUTION_KIND] ?? {}).filter((answer) => answer.by === "user" && answer.answer !== "later").length,
      total: catalog?.items.filter((record) => record.kinds.includes(INSTITUTION_KIND)).length ?? 0,
    },
    answers: { user: answerCount("user"), default: answerCount("default") },
    costliest, verdicts: [...verdicts],
  };
}
