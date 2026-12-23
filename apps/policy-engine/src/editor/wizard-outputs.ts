/** Writes the files of one policy wizard run: a verified archive per device kind, the answers, the score, and the follow-up lists. */
import { join } from "node:path";
import type { buildFromAnswers } from "../assurance/answers-build.js";
import type { QuestionCatalog, WizardAnswersFile, WizardScore } from "../assurance/question-contracts.js";
import { writePrivateFileAtomic } from "../platform/filesystem/atomic-private-file.js";
import { buildVerifiedEditorArchive } from "./editor-build-publish.js";

export interface WizardOutputFile { readonly kind: string; readonly name: string }

function writeJsonFile(path: string, value: unknown): void {
  writePrivateFileAtomic(path, Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8"), { force: true, label: "Wizard output" });
}

/** The file name of a policy: `<kind>.rexp` for a base or a lone policy, `<kind>--<departmentId>.rexp` for a package. */
export function wizardArchiveName(kind: string, department?: string): string { return `${department === undefined ? kind : `${kind}--${department}`}.rexp`; }

function configurationTypes(policy: ReturnType<typeof buildFromAnswers>["policies"][number]): string {
  const counts = new Map<string, number>();
  for (const configuration of policy.configurations) {
    const type = String((configuration.details as { type?: unknown } | undefined)?.type ?? "?");
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return counts.size === 0 ? "none" : [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([type, count]) => (count > 1 ? `${type} (${String(count)})` : type)).join(", ");
}

/** The files to import, in import order, for kinds that have departments. */
function importSheet(result: ReturnType<typeof buildFromAnswers>): string {
  const departed = new Set(result.policies.filter((policy) => policy.department !== undefined).map((policy) => policy.kind));
  const rows = result.policies.filter((policy) => departed.has(policy.kind))
    .map((policy, index) => `| ${String(index + 1)} | ${wizardArchiveName(policy.kind, policy.department)} | ${policy.name} | ${policy.department === undefined ? "base" : "department package"} | ${configurationTypes(policy)} |`);
  return [
    "# Import sheet", "",
    "Import the files in this order. Every department package must rank better than its base: give it a lower priority number.",
    "A device gets the base and exactly one package of its department; never assign two packages of one kind to a device.", "",
    "| Order | File | Policy | Role | Configuration types |", "|---:|---|---|---|---|", ...rows, "",
    "Restrictions of an Apple base and its package are delivered together (the stricter value per key applies). Windows custom settings (WINDOWS_CUSTOM_CSP) are single entries: those every department shares are in the base, the others in the packages, and a device needs both. Every other configuration type comes whole from the package when it has one, otherwise from the base.", "",
  ].join("\n");
}

/** Throws before any answers or score file is written when an archive fails verification. */
export function writeWizardOutputs(out: string, key: string, catalog: QuestionCatalog, file: WizardAnswersFile, result: ReturnType<typeof buildFromAnswers>, score: WizardScore): WizardOutputFile[] {
  const written: WizardOutputFile[] = [];
  for (const policy of result.policies) {
    const name = wizardArchiveName(policy.kind, policy.department);
    if (!buildVerifiedEditorArchive({ workspace: policy.workspace, output: join(out, name), key }).ok) throw new Error(`Archive verification failed for ${name}`);
    written.push({ kind: policy.department === undefined ? policy.kind : `${policy.kind}--${policy.department}`, name });
  }
  const records = new Map(catalog.items.map((record) => [record.item, record]));
  const detail = (kind: string, item: string, department?: string): Record<string, unknown> => ({ kind, ...(department === undefined ? {} : { department }), item, question: records.get(item)?.question, ref: records.get(item)?.ref });
  const tasks = score.verdicts.filter((entry) => entry.verdict === "planned" || entry.verdict === "not-in-place" || entry.verdict === "cannot-build")
    .map((entry) => ({ ...detail(entry.kind, entry.item, entry.department), verdict: entry.verdict, ...(entry.reason === undefined ? {} : { reason: entry.reason }) }));
  // A built setting can depend on something the policy does not carry (Edge's policy definitions on the device).
  // A need that starts with a platform id ("WINDOWS: …") counts only for device kinds of that platform.
  const platforms = new Map(catalog.deviceKinds.map((kind) => [kind.id, kind.platform]));
  const needsOf = (kind: string, item: string): string[] => (records.get(item)?.needs ?? []).flatMap((need) => {
    const scoped = /^([A-Z_]+): (.+)$/su.exec(need);
    return scoped === null ? [need] : scoped[1] === platforms.get(kind) ? [scoped[2]!] : [];
  });
  const prerequisites = score.verdicts.filter((entry) => entry.verdict === "met" && needsOf(entry.kind, entry.item).length > 0)
    .map((entry) => ({ ...detail(entry.kind, entry.item, entry.department), verdict: "prerequisite", needs: needsOf(entry.kind, entry.item) }));
  const checks = score.verdicts.filter((entry) => entry.verdict !== "unanswered" && entry.verdict !== "not-applicable" && (records.get(entry.item)?.checks ?? []).length > 0)
    .map((entry) => ({ ...detail(entry.kind, entry.item, entry.department), checks: records.get(entry.item)!.checks, ...(file.verified?.[entry.kind]?.[entry.item] === undefined ? {} : { verified: file.verified[entry.kind]![entry.item] }) }));
  if (result.policies.some((policy) => policy.department !== undefined)) {
    writePrivateFileAtomic(join(out, "import-sheet.md"), Buffer.from(importSheet(result), "utf8"), { force: true, label: "Wizard output" });
    written.push({ kind: "import-sheet", name: "import-sheet.md" });
  }
  for (const [name, value] of [["answers", file], ["score", score], ["tasks", [...tasks, ...prerequisites]], ["device-checks", checks]] as const) {
    writeJsonFile(join(out, `${name}.json`), value);
    written.push({ kind: name, name: `${name}.json` });
  }
  return written;
}
