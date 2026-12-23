/** React state for text drafts and row keys; the rules are in text-draft.ts. */
import { useState } from "react";
import { followStored, rowKeys, startDraft, type SameValue, type TextDraft } from "./text-draft.js";

/** `settle` marks the text as applied: the value it was turned into replaces it. */
export function useTextDraft(stored: string, same: SameValue, keepTyped = false): { readonly draft: TextDraft; readonly type: (text: string) => void; readonly reset: () => void; readonly settle: () => void } {
  const [saved, setDraft] = useState(() => startDraft(stored));
  const draft = followStored(saved, stored, same, keepTyped);
  if (draft !== saved) setDraft(draft);
  return { draft, type: (text) => setDraft({ ...draft, text, touched: true }), reset: () => setDraft(startDraft(stored)), settle: () => setDraft({ ...draft, touched: false }) };
}

export function useRowKeys(count: number): { readonly keys: readonly number[]; readonly drop: (index: number) => void } {
  const [saved, setKeys] = useState<readonly number[]>(() => rowKeys([], count));
  const keys = saved.length === count ? saved : rowKeys(saved, count);
  if (keys !== saved) setKeys(keys);
  return { keys, drop: (index) => setKeys(keys.filter((_, current) => current !== index)) };
}
