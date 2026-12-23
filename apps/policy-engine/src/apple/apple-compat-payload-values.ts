/** Derives the form values of an Apple compatibility setting from a payload. */
import type { AppleCompatField, AppleCompatSetting, JsonRecord } from "./apple-compat-types.js";
import { asRecord } from "../platform/serialization/json-guards.js";
import { fieldValueFromPayload } from "./apple-compat-field-values.js";
import { firstEntry, hasOwn, stringValue } from "./apple-compat-value-primitives.js";

/** `omit` leaves out what the payload does not say, so that a missing key never looks like a set value. */
export function compatValuesFromPayload(setting: AppleCompatSetting, body: JsonRecord, missing: "blank" | "omit" = "blank"): JsonRecord {
  const values: JsonRecord = {};
  if (setting.builder !== "generic-json") {
    for (const [id, value] of Object.entries(firstEntryValues(setting, body))) if (value !== undefined || missing === "blank") values[id] = value ?? BLANK_ENTRY_VALUES[id] ?? "";
    if (setting.builder === "system-migration" && missing === "blank") values.payloadKeysJson = JSON.stringify(body, null, 2);
    return values;
  }
  for (const field of setting.fields) {
    if (field.payloadKey !== undefined && hasOwn(body, field.payloadKey)) values[field.id] = fieldValueFromPayload(field, body[field.payloadKey]);
    else if (missing === "blank") values[field.id] = blankValue(field);
  }
  if (missing === "blank") values.payloadKeysJson = JSON.stringify(body, null, 2);
  // An empty number has no value; the stored metadata must stay plain JSON.
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

const BLANK_VALUES: Partial<Record<AppleCompatField["kind"], () => unknown>> = {
  string: () => "", textarea: () => "", json: () => "", list: () => [], "object-list": () => [], "key-value-list": () => ({}), integer: () => undefined, number: () => undefined,
};

/** Fields of the special forms that show something else than an empty text while the payload does not hold them. */
const BLANK_ENTRY_VALUES: JsonRecord = { migrationContext: "Windows", sourcePathInUserHome: false, targetPathInUserHome: false, associatedDomains: [] };

/** A switch has no blank state, so it keeps showing its default. */
function blankValue(field: AppleCompatField): unknown {
  return (BLANK_VALUES[field.kind] ?? (() => field.defaultValue))();
}

function firstEntryValues(setting: AppleCompatSetting, body: JsonRecord): JsonRecord {
  switch (setting.builder) {
    case "pppc": {
      const [service, rules] = firstEntry(asRecord(body.Services));
      const rule = firstRecord(rules);
      return { service, authorization: stringValue(rule?.Authorization), codeRequirement: stringValue(rule?.CodeRequirement), identifier: stringValue(rule?.Identifier), identifierType: stringValue(rule?.IdentifierType) };
    }
    case "managed-preferences": {
      const [domain, domainPayload] = firstEntry(asRecord(body.PayloadContent));
      const [key, value] = firstEntry(asRecord(firstRecord(asRecord(domainPayload)?.Forced)?.mcx_preference_settings));
      return { domain, key, value: value === undefined || typeof value === "string" ? value : JSON.stringify(value) };
    }
    case "associated-domains":
      return { applicationIdentifier: stringValue(body.ApplicationIdentifier), associatedDomains: Array.isArray(body.AssociatedDomains) ? body.AssociatedDomains.filter((entry): entry is string => typeof entry === "string") : undefined };
    case "managed-login-items": {
      const rule = firstRecord(body.Rules);
      return { comment: stringValue(rule?.Comment), bundleIdentifier: stringValue(rule?.RuleValue), teamIdentifier: stringValue(rule?.TeamIdentifier) };
    }
    case "system-migration": {
      const behavior = firstRecord(body.CustomBehavior);
      const path = firstRecord(behavior?.Paths);
      return {
        migrationContext: stringValue(behavior?.Context),
        sourcePath: stringValue(path?.SourcePath),
        sourcePathInUserHome: path?.SourcePathInUserHome,
        targetPath: stringValue(path?.TargetPath),
        targetPathInUserHome: path?.TargetPathInUserHome,
      };
    }
    case "generic-json":
      return {};
  }
}

function firstRecord(value: unknown): JsonRecord | undefined {
  return Array.isArray(value) ? asRecord(value[0]) : undefined;
}
