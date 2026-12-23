/** Splits the merged field values of the departments of one device kind into a base and one package per department, and joins them again. */
import { canonicalJson } from "../platform/serialization/canonical-json-text.js";
import type { JsonRecord } from "../platform/serialization/json-guards.js";
import type { AssuranceMapping } from "./assurance-contracts.js";
import { leaves, pointerSet } from "./question-session.js";

interface MergedEntry { readonly mapping: AssuranceMapping; readonly values: JsonRecord }
/** Mapping key (with the name of a Windows custom setting) → the fields one policy writes there. */
export type MergedMap = Map<string, MergedEntry>;

// Relution delivers the restrictions of every assigned policy and applies the stricter value per key; every other type comes whole from the best-ranked policy.
// Windows custom settings are split by name (each name is a configuration of its own), on the assumption that Relution delivers the entries of all assigned policies.
const RESTRICTION_TARGETS = new Set(["IOS_RESTRICTION", "MACOS_RESTRICTION"]);

function emptyLike(entry: MergedEntry): { mapping: AssuranceMapping; values: JsonRecord } { return { mapping: entry.mapping, values: {} }; }
function same(left: unknown, right: unknown): boolean { return canonicalJson(left) === canonicalJson(right); }

/** Restriction key by key: a value every department sets equally goes to the base, any other key to the package of each department that has it. */
function splitRestriction(key: string, entries: ReadonlyMap<string, MergedEntry>, base: MergedMap, packages: ReadonlyMap<string, MergedMap>): void {
  const fields = new Map(Array.from(entries, ([department, entry]) => [department, new Map(leaves(entry.values).filter(([pointer]) => pointer !== ""))] as const));
  const pointers = new Set([...fields.values()].flatMap((own) => [...own.keys()]));
  const first = [...entries.values()][0]!;
  for (const pointer of pointers) {
    const values = [...fields.values()].map((own) => own.get(pointer));
    if (fields.size === packages.size && values.every((value) => value !== undefined && same(value, values[0]))) {
      const target = base.get(key) ?? { ...emptyLike(first) }; base.set(key, target);
      pointerSet(target.values, pointer, values[0]);
      continue;
    }
    for (const [department, own] of fields) {
      if (!own.has(pointer)) continue;
      const target = packages.get(department)!.get(key) ?? { ...emptyLike(first) }; packages.get(department)!.set(key, target);
      pointerSet(target.values, pointer, own.get(pointer));
    }
  }
}

/** A configuration every department writes equally stays in the base; any other goes whole into the package of each department that has it. */
export function splitLayers(departments: ReadonlyMap<string, MergedMap>): { base: MergedMap; packages: Map<string, MergedMap> } {
  const base: MergedMap = new Map();
  const packages = new Map([...departments.keys()].map((department) => [department, new Map() as MergedMap]));
  const keys = new Set([...departments.values()].flatMap((merged) => [...merged.keys()]));
  for (const key of keys) {
    const entries = new Map([...departments].flatMap(([department, merged]) => (merged.has(key) ? [[department, merged.get(key)!] as const] : [])));
    const first = [...entries.values()][0]!;
    if (RESTRICTION_TARGETS.has(first.mapping.target)) splitRestriction(key, entries, base, packages);
    else if (entries.size === departments.size && [...entries.values()].every((entry) => same(entry.values, first.values))) base.set(key, first);
    else for (const [department, entry] of entries) packages.get(department)!.set(key, entry);
  }
  return { base, packages };
}

/** What a device gets from a base and a package: restriction keys united, every other configuration from the package when it has one, else from the base. */
export function combineLayers(base: MergedMap, pack: MergedMap): MergedMap {
  const combined: MergedMap = new Map();
  for (const [key, entry] of [...base, ...pack]) {
    const have = combined.get(key);
    if (have !== undefined && RESTRICTION_TARGETS.has(entry.mapping.target)) {
      const values = structuredClone(have.values);
      for (const [pointer, value] of leaves(entry.values)) if (pointer !== "") pointerSet(values, pointer, value);
      combined.set(key, { mapping: entry.mapping, values });
    } else combined.set(key, entry);
  }
  return combined;
}

/** Problems when base plus package does not give the department's own merge back. */
export function layerProblems(label: string, unsplit: MergedMap, base: MergedMap, pack: MergedMap): string[] {
  const view = (merged: MergedMap): string => canonicalJson([...merged].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return view(combineLayers(base, pack)) === view(unsplit) ? [] : [`${label}: the base and the package together do not equal the department's own policy`];
}
