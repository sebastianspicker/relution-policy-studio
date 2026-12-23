/** Parses command-line arguments without applying command semantics. */
import { cliError } from "./cli-arg-values.js";
import { allowedFlags } from "./command-flags.js";
import type { ParsedArgs } from "./contracts.js";

export type { ParsedArgs } from "./contracts.js";

const BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  "force", "pretty", "json", "once", "sort-ascending", "allow-local-service-hosts", "allow-heuristic-runtime-metadata", "draft", "set-aside-unknown", "score-only",
]);
/** Options that can be given several times; the values are collected as one comma-separated list. */
const LIST_FLAGS: ReadonlySet<string> = new Set(["expected-policy", "status", "ownership", "kinds"]);

/** Messages name an option but never its value, which can be a passphrase or a token. */
export function parseArgs(argv: string[]): ParsedArgs {
  if (argv.some((token) => token === "--help" || token === "-h")) return { command: "help", positionals: [], options: {} };
  const [command, ...rest] = argv[0]?.startsWith("--") === true ? [undefined, ...argv] : argv;
  const positionals: string[] = [];
  const options: Record<string, string | boolean> = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const equals = token.indexOf("=");
    const name = token.slice(2, equals < 0 ? undefined : equals);
    if (name === "allow-network-editor") cliError("Option --allow-network-editor was removed; the editor is loopback-only.");
    let value: string | true;
    if (BOOLEAN_FLAGS.has(name)) {
      if (equals >= 0 && !["true", "false"].includes(token.slice(equals + 1))) cliError(`Option --${name} takes no value`);
      if (token.slice(equals + 1) === "false") continue;
      value = true;
    } else if (equals >= 0) {
      value = token.slice(equals + 1);
      if (value.length === 0) cliError(`Missing value for --${name}`);
    } else {
      const next = rest[index + 1];
      if (next === undefined || next.startsWith("--")) cliError(`Missing value for --${name}`);
      value = next;
      index += 1;
    }
    const earlier = options[name];
    if (earlier !== undefined && !LIST_FLAGS.has(name) && !(command === "relution" && name === "platform")) cliError(`Option --${name} was given more than once`);
    options[name] = typeof earlier === "string" && typeof value === "string" ? `${earlier},${value}` : value;
  }
  assertKnownFlags(command, positionals[0], Object.keys(options));
  return { command, positionals, options };
}

function assertKnownFlags(command: string | undefined, action: string | undefined, names: readonly string[]): void {
  const allowed = allowedFlags(command, action);
  const unknown = allowed === undefined ? undefined : names.find((name) => !allowed.flags.includes(name));
  if (allowed === undefined || unknown === undefined) return;
  const known = allowed.flags.map((name) => ` --${name}`).join("");
  cliError(`Unknown option --${unknown} for ${allowed.name}.${known.length === 0 ? "" : ` Known:${known}`}`);
}
