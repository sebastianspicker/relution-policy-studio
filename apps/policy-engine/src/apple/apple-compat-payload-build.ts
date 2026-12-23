/** Builds the payload part of the settings whose form does not map field by field to payload keys. */
import type { AppleCompatSetting, JsonRecord } from "./apple-compat-types.js";
import { listValue, stringValue } from "./apple-compat-value-primitives.js";

export function formPayload(setting: AppleCompatSetting, values: JsonRecord): JsonRecord {
  const text = (id: string, fallback = ""): string => stringValue(values[id]) ?? fallback;
  switch (setting.builder) {
    case "pppc":
      return {
        Services: { [text("service", "Accessibility")]: [{
          Authorization: text("authorization", "Allow"),
          CodeRequirement: text("codeRequirement"),
          Identifier: text("identifier"),
          IdentifierType: text("identifierType", "bundleID"),
        }] },
      };
    case "managed-preferences":
      return { PayloadContent: { [text("domain", "com.example.app")]: { Forced: [{ mcx_preference_settings: { [text("key", "ExampleKey")]: values.value ?? "" } }] } } };
    case "associated-domains":
      return { ApplicationIdentifier: text("applicationIdentifier"), AssociatedDomains: listValue(values.associatedDomains) };
    case "managed-login-items":
      return { Rules: [{ Comment: text("comment"), RuleType: "BundleIdentifier", RuleValue: text("bundleIdentifier"), TeamIdentifier: text("teamIdentifier") }] };
    case "system-migration":
      return {
        CustomBehavior: [{
          Context: text("migrationContext", "Windows"),
          Paths: [{
            SourcePath: text("sourcePath"),
            SourcePathInUserHome: values.sourcePathInUserHome === true,
            TargetPath: text("targetPath"),
            TargetPathInUserHome: values.targetPathInUserHome === true,
          }],
        }],
      };
    case "generic-json":
      return {};
  }
}

const FORM_PAYLOAD_KEYS = {
  "pppc": "Services",
  "managed-preferences": "PayloadContent",
  "associated-domains": "AssociatedDomains",
  "managed-login-items": "Rules",
  "system-migration": "CustomBehavior",
  "generic-json": undefined,
} as const satisfies Record<AppleCompatSetting["builder"], string | undefined>;

/** The one key that a form with its own payload shape writes; undefined when fields map to keys one by one. */
export function formPayloadKey(setting: AppleCompatSetting): string | undefined {
  return FORM_PAYLOAD_KEYS[setting.builder];
}
