/** The stored payload is the truth of a mobileconfig configuration; editors read it and change single keys of it. */
import { appleProfileMetadata } from "./apple-profile.js";
import { omitPayloadShell } from "./apple-payload-json.js";
import { canonicalJson } from "../platform/serialization/canonical-json-text.js";
import { asRecord, type JsonRecord } from "../platform/serialization/json-guards.js";

/** The payload keys without the shell: from this studio's envelope, or from an uploaded profile. */
export function storedPayloadBody(details: JsonRecord | undefined): JsonRecord | undefined {
  const content = asRecord(details?.payloadContent);
  const payload = appleProfileMetadata(details) === undefined && typeof content?.PayloadType === "string" ? content : asRecord(content?.payload);
  return payload === undefined ? undefined : omitPayloadShell(payload);
}

/** The payload type a profile really carries, whoever wrote it. */
export function storedPayloadType(details: JsonRecord | undefined): string | undefined {
  return details?.type === "APPLE_MOBILECONFIG" && typeof details.secondLevelPayloadType === "string" ? details.secondLevelPayloadType : undefined;
}

export function samePayloadValue(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

export function hiddenContentMessage(key: string): string {
  return `"${key}" holds more than this form can show. Edit it as payload JSON, so that nothing is lost.`;
}

/** Whether everything stored is part of what the form would write; what the form adds on top loses nothing. */
export function formShowsAll(shown: unknown, stored: unknown): boolean {
  if (Array.isArray(stored)) return Array.isArray(shown) && stored.length <= shown.length && stored.every((entry, index) => formShowsAll(shown[index], entry));
  const storedRecord = asRecord(stored);
  if (storedRecord === undefined) return stored === undefined || samePayloadValue(shown, stored);
  const shownRecord = asRecord(shown);
  return shownRecord !== undefined && Object.entries(storedRecord).every(([key, value]) => Object.hasOwn(shownRecord, key) && formShowsAll(shownRecord[key], value));
}

/** Refuses an edit that would drop content the form cannot show. */
export function assertFormShowsAll(shown: unknown, stored: unknown, title: string, key: string): void {
  if (!formShowsAll(shown, stored)) throw new Error(`${title}: ${hiddenContentMessage(key)}`);
}
