/** Maps Apple YAML field metadata to editor types, labels, defaults, and choices. */
import type { AppleSchemaEntry, AppleSchemaFieldKind } from "./apple-schema-types.js";
import { asRecord, stringValue, type JsonRecord } from "../platform/serialization/json-guards.js";

const APPLE_TYPE_FIELD_KINDS: Record<string, AppleSchemaFieldKind> = {
  "<boolean>": "boolean",
  "<integer>": "integer",
  "<real>": "number",
  "<number>": "number",
  "<array>": "list",
  "<dictionary>": "json",
  "<data>": "data",
};
const VARIABLE_SAFE_FIELD_KINDS = new Set<AppleSchemaFieldKind>(["string", "textarea"]);
const APPLE_SCHEMA_FIELD_DEFAULTS: Partial<Record<AppleSchemaFieldKind, unknown>> = {
  boolean: false,
  integer: 0,
  number: 0,
  json: "{}",
};

export function labelAppleSchemaIdentifier(identifier: string): string {
  return identifier
    .replace(/^com\.apple\./u, "")
    .replace(/(?:^|[.\-_]+)([^.\-_])/gu, (_match, initial: string, offset: number) => `${offset === 0 ? "" : " "}${initial.toUpperCase()}`);
}

export function appleSchemaFieldKind(value: JsonRecord): AppleSchemaFieldKind {
  const type = stringValue(value.type);
  if (type !== "<array>") return APPLE_TYPE_FIELD_KINDS[type ?? ""] ?? "string";
  const subkeys = Array.isArray(value.subkeys) ? value.subkeys : [];
  const child = subkeys.length === 1 ? asRecord(subkeys[0]) : undefined;
  return stringValue(child?.type) === "<string>" ? "list" : "json";
}

export function appleSchemaFieldDefault(kind: AppleSchemaFieldKind, appleType?: string): unknown {
  if (kind === "json" && appleType === "<array>") return "[]";
  return kind === "list" ? [] : APPLE_SCHEMA_FIELD_DEFAULTS[kind] ?? "";
}

/**
 * Required fields that Apple defines as arrays of dictionaries, data or arrays. The bundled catalogue predates the
 * distinction and gives all of them "{}" as default; a refreshed one carries "[]" itself.
 */
const REQUIRED_ARRAYS = new Set([
  "profile:com.apple.security.acme/Subject",
  "profile:com.apple.airprint/AirPrint",
  "profile:com.apple.apn.managed/DefaultsData",
  "profile:com.apple.vpn.managed.appmapping/AppLayerVPNMapping",
  "profile:com.apple.associated-domains/Configuration",
  "profile:com.apple.asam/AllowedApplications",
  "profile:com.apple.declarations/Declarations",
  "profile:com.apple.education/Groups",
  "profile:com.apple.education/Users",
  "profile:com.apple.homescreenlayout/Pages",
  "profile:com.apple.loginitems.managed/AutoLaunchedApplicationDictionary-managed",
  "profile:com.apple.osxserver.account/ConfiguredAccounts",
  "profile:com.apple.notificationsettings/NotificationSettings",
  "profile:com.apple.dashboard/WhiteList",
  "profile:com.apple.relay.managed/Relays",
  "profile:com.apple.servicemanagement/Rules",
  "ddm-configuration:com.apple.configuration.management.status-subscriptions/StatusItems",
  "mdm-command:LOMDeviceRequest/RequestList",
  "mdm-command:ScheduleOSUpdate/Updates",
  "mdm-command:Settings/Settings",
]);

export function withArrayDefaults(entry: AppleSchemaEntry): AppleSchemaEntry {
  if (!entry.fields.some((field) => REQUIRED_ARRAYS.has(`${entry.id}/${field.path}`))) return entry;
  return { ...entry, fields: entry.fields.map((field) => REQUIRED_ARRAYS.has(`${entry.id}/${field.path}`) ? { ...field, defaultValue: "[]" } : field) };
}

export function isAppleSchemaVariableSafe(kind: AppleSchemaFieldKind): boolean {
  return VARIABLE_SAFE_FIELD_KINDS.has(kind);
}

export function appleSchemaStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}
