/** Device-check marks belong to the answer that was checked; a changed answer or value drops them. */
import { canonicalJson } from "../platform/serialization/canonical-json-text.js";
import type { WizardAnswer, WizardAnswersFile } from "./question-contracts.js";

/** What a device of the kind can show for an item: the kind's answer and those of its departments. */
function checkedState(file: WizardAnswersFile, kind: string, item: string): string {
  const shown = (answer: WizardAnswer | undefined): unknown => (answer === undefined ? null : [answer.answer, answer.value ?? null]);
  const departments = Object.entries(file.departmentAnswers?.[kind] ?? {}).filter(([, items]) => items[item] !== undefined).map(([id, items]) => [id, shown(items[item])]);
  return canonicalJson([shown(file.answers[kind]?.[item]), departments]);
}

export function withoutOutdatedMarks(before: WizardAnswersFile, after: WizardAnswersFile): WizardAnswersFile {
  if (after.verified === undefined) return after;
  const { verified, ...rest } = after;
  const kept = Object.entries(verified).map(([kind, items]) => [kind, Object.fromEntries(Object.entries(items)
    .filter(([item]) => before.answers[kind]?.[item] === undefined || checkedState(before, kind, item) === checkedState(after, kind, item)))] as const)
    .filter(([, items]) => Object.keys(items).length > 0);
  return kept.length === 0 ? rest : { ...rest, verified: Object.fromEntries(kept) };
}
