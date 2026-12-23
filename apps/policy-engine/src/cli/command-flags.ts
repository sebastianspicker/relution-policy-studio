/** Lists the options every command accepts, so that a misspelled one is refused instead of ignored. */

const RELUTION_CONNECTION = ["host", "token", "protocol", "port", "base-path", "allow-local-service-hosts", "json"];
const RELUTION_QUERY = ["platform", "status", "ownership", "search", "limit", "offset", "sort-field", "sort-ascending"];
const RELUTION_ASSESSMENT = ["expected-policy", "inactive-warning-days", "inactive-problem-days", "workspace"];
const EDITOR = ["key", "out", "workspace", "bundle", "host", "port", "once", "editor-api-token", "allow-local-service-hosts"];

/** Keys are a command, or a command with its action. */
const COMMAND_FLAGS: Readonly<Record<string, readonly string[]>> = {
  help: [],
  inspect: ["key", "json"],
  verify: ["key", "json"],
  extract: ["key", "out", "force", "pretty"],
  pack: ["key", "out", "force"],
  "templates refresh": ["image", "jar", "server-version", "out", "allow-heuristic-runtime-metadata"],
  "templates list": ["bundle", "platform", "json"],
  audit: ["bundle", "key", "sample", "json-out", "markdown-out", "json"],
  "apple-compat list": ["bundle", "json"],
  "apple-compat audit": ["bundle", "json-out", "markdown-out", "json"],
  "apple-schema refresh": ["revision", "source", "out", "json"],
  "apple-schema list": ["catalog", "kind", "json"],
  "apple-schema audit": ["catalog", "json"],
  "relution test": RELUTION_CONNECTION,
  "relution devices": [...RELUTION_CONNECTION, ...RELUTION_QUERY],
  "relution assess": [...RELUTION_CONNECTION, ...RELUTION_QUERY, ...RELUTION_ASSESSMENT],
  "relution audit": [...RELUTION_CONNECTION, ...RELUTION_QUERY, ...RELUTION_ASSESSMENT],
  mdm: ["json"],
  "wizard check": ["catalog", "bundle", "json"],
  "wizard init": ["kinds", "departments", "mode", "level", "need", "catalog", "bundle", "out", "force"],
  wizard: ["answers", "mode", "out", "key", "score-only", "draft", "set-aside-unknown", "catalog", "bundle", "json"],
  new: ["platform", "name", "workspace", "bundle", "force"],
  edit: [...EDITOR, "force"],
  serve: [...EDITOR, "platform", "name"],
};

/** The options of a command and its name, or undefined when it does not exist; its handler then says so. Without a command, `rexp` serves. */
export function allowedFlags(command = "serve", action = ""): { readonly name: string; readonly flags: readonly string[] } | undefined {
  for (const name of [`${command} ${action}`, command]) {
    const flags = Object.hasOwn(COMMAND_FLAGS, name) ? COMMAND_FLAGS[name] : undefined;
    if (flags !== undefined) return { name, flags };
  }
  return undefined;
}
