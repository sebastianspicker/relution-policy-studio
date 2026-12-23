/** Keeps what a person types apart from the stored value, so that storing a tidied value never rewrites the text. */
export interface TextDraft {
  readonly text: string;
  /** The stored value the text was last in step with. */
  readonly base: string;
  readonly touched: boolean;
  /** The stored value changed while an unapplied text was open. */
  readonly stale: boolean;
}

export const STALE_DRAFT_MESSAGE = "The value changed after this text was edited. Apply replaces the newer value, Reset loads it.";

export type SameValue = (text: string, stored: string) => boolean;

export function startDraft(stored: string): TextDraft {
  return { text: stored, base: stored, touched: false, stale: false };
}

/** `keepTyped` is for editors with an Apply button; live fields follow the stored value, for example after undo. */
export function followStored(draft: TextDraft, stored: string, same: SameValue, keepTyped: boolean): TextDraft {
  if (draft.base === stored) return draft;
  if (draft.touched && same(draft.text, stored)) return { ...startDraft(stored), text: draft.text };
  return draft.touched && keepTyped ? { ...draft, base: stored, stale: true } : startDraft(stored);
}

export function sameLines(text: string, stored: string): boolean {
  return tidyLines(text) === tidyLines(stored);
}

export function sameNumber(text: string, stored: string): boolean {
  return text.trim() === "" || (stored !== "" && Number(text) === Number(stored));
}

export function sameJson(text: string, stored: string): boolean {
  try {
    return JSON.stringify(JSON.parse(text)) === JSON.stringify(JSON.parse(stored));
  } catch {
    return text.trim() === stored.trim();
  }
}

function tidyLines(text: string): string {
  return text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).join("\n");
}

/** Stable keys for rows without an id of their own: they follow the row, not its position or content. */
export function rowKeys(keys: readonly number[], count: number): readonly number[] {
  const next = Math.max(-1, ...keys) + 1;
  return keys.length >= count ? keys.slice(0, count) : [...keys, ...Array.from({ length: count - keys.length }, (_, index) => next + index)];
}
