/** Contracts of the policy wizard: question catalogue, answers file, verdicts and score. No runtime imports, so the browser can share them. */
import type { AssuranceConstraint, AssuranceMapping } from "./assurance-contracts.js";

export type WizardCatalogueId = "gspp" | "itgs" | "cis" | "vendor";
export type WizardMode = "quick" | "normal" | "detailed";
export type ProtectionLevel = "essential" | "managed" | "high";
export type ProtectionNeed = "normal" | "raised";
export type QuestionStrength = "must" | "should" | "may" | "level-1" | "level-2" | "vendor";
type QuestionKind = "setting" | "parameter" | "attestation";
/** verified: confirmed by a person; exact: validated catalogue mapping; candidate: heuristic, never built or scored; none: no setting exists. */
export type QuestionMappingState = "verified" | "exact" | "candidate" | "none";

export const WIZARD_MODES: readonly WizardMode[] = ["quick", "normal", "detailed"];
export const WIZARD_CATALOGUES: readonly WizardCatalogueId[] = ["gspp", "itgs", "cis", "vendor"];
export const DEFAULT_CATALOGUE_WEIGHTS: Readonly<Record<WizardCatalogueId, number>> = { gspp: 35, itgs: 15, cis: 35, vendor: 15 };
/** Answers every item offers besides its own: outside this device, or decided later (counts as unanswered). */
export const UNIVERSAL_ANSWERS = ["na", "later"] as const;
/** A setting item may also be attested: on this device kind the operating system or another function already does it. Needs a reason. */
export const ATTESTED_ELSEWHERE = "in-place";
/** The device kind of the institution questionnaire: organizational controls, answered once, never built into an archive. */
export const INSTITUTION_KIND = "institution";
/** Department ids become part of file names and routes. */
export const DEPARTMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/u;
/** The key of a score row: the device kind, or `<kind>/<departmentId>` for a department of it. */
export function scoreRowKey(kind: string, department?: string): string { return department === undefined ? kind : `${kind}/${department}`; }
export const ATTESTATION_ANSWERS = ["in-place", "planned", "not-in-place", "not-relevant"] as const;

/** One field group an answer writes. `platform` limits it to device kinds of that platform (Grundschutz++ and shared items). */
export interface QuestionSet extends AssuranceMapping {
  readonly platform?: string;
}

interface QuestionAnswerOption {
  /** "comply", "stricter", "deviate" for settings and parameters; the ATTESTATION_ANSWERS for attestations. */
  readonly id: string;
  readonly label: string;
  readonly effect?: string;
  readonly sets?: readonly QuestionSet[];
  readonly needsReason?: boolean;
}

/** A value the source leaves open; the comply answer carries it and writes it to `path` of the first set. */
export interface QuestionParameter {
  readonly path: string;
  readonly valueType: "boolean" | "integer" | "number" | "string" | "enum";
  readonly minimum?: number;
  readonly maximum?: number;
  readonly allowedValues?: readonly unknown[];
  readonly defaultValue?: unknown;
}

export interface QuestionRecord {
  /** Catalogue item id: the assurance catalogue id ("cis:…", "vendor:…", "bsi:…") or "gspp:<uuid>". */
  readonly item: string;
  readonly catalogue: WizardCatalogueId;
  /** The source's own identifier and section, for display and grouping ("3.2.1.4", "3.2.1"). */
  readonly ref: string;
  readonly section: string;
  /** Device kinds the item applies to; empty when no supported device kind uses it. */
  readonly kinds: readonly string[];
  /** Benchmark this CIS item belongs to; only the benchmark chosen for the device kind's OS version applies. */
  readonly benchmark?: string;
  readonly strength: QuestionStrength;
  readonly kind: QuestionKind;
  /** The shortest mode that asks the item. */
  readonly askIn: WizardMode;
  readonly question: string;
  /** What the source wants, one line. */
  readonly asks: string;
  readonly why: string;
  readonly effect: { readonly comply: string; readonly deviate: string };
  /** German original of a Grundschutz statement. */
  readonly sourceText?: string;
  readonly answers: readonly QuestionAnswerOption[];
  readonly parameter?: QuestionParameter;
  readonly recommended: Readonly<Record<ProtectionLevel, string>>;
  /** Items whose comply answer sets the same fields; computed from the mappings. An id ending in "#part" shares only some fields and stays its own question. */
  readonly sameAs: readonly string[];
  /** "differ": linked items ask different values, the stricter satisfies both; "contradict": no value satisfies both. */
  readonly linkState?: "agree" | "differ" | "contradict";
  readonly needs: readonly string[];
  readonly mapping: QuestionMappingState;
  /** Ordered comparisons of the comply answer, so a stricter built value counts as met. */
  readonly constraints?: readonly AssuranceConstraint[];
  /** True when the platform default already is the asked state. */
  readonly defaultMeets?: boolean;
  readonly checks?: readonly string[];
  /** True while the wording is generated and not yet curated. */
  readonly draft: boolean;
  readonly source: { readonly digest: string; readonly version: string };
}

/** A curated question that answers several items at once (quick mode, and settings shared across platforms). */
export interface QuestionBundle {
  readonly id: string;
  readonly askIn: WizardMode;
  readonly question: string;
  readonly why: string;
  /** `apply` is the item answer id given to every member; `applyPer` overrides it for single items. */
  readonly answers: readonly { readonly id: string; readonly label: string; readonly effect?: string; readonly apply: string; readonly applyPer?: Readonly<Record<string, string>> }[];
  readonly recommended: Readonly<Record<ProtectionLevel, string>>;
  readonly items: readonly string[];
}

export interface WizardDeviceKind {
  readonly id: string;
  readonly label: string;
  readonly platform: string;
  /** CIS benchmarks by OS major version; the newest one not above the fleet's newest version applies. */
  readonly benchmarks: readonly { readonly osVersion: string; readonly id: string; readonly title: string }[];
}

export interface QuestionCatalog {
  readonly schemaVersion: 1;
  readonly generatedBy: string;
  /** Relution release the `sets` were validated against. */
  readonly serverRelease: string;
  /** sha256 per input file; an answers file records them and a score carries them. */
  readonly digests: Readonly<Record<string, string>>;
  readonly catalogues: readonly { readonly id: WizardCatalogueId; readonly title: string; readonly version: string }[];
  readonly deviceKinds: readonly WizardDeviceKind[];
  readonly bundles: readonly QuestionBundle[];
  readonly items: readonly QuestionRecord[];
  readonly summary: {
    readonly items: number;
    readonly drafts: number;
    readonly byMapping: Readonly<Record<QuestionMappingState, number>>;
    /** Organizational and infrastructure Grundschutz++ controls, answered in the institution questionnaire. */
    readonly organizationalControls: number;
  };
}

export interface WizardDepartment {
  readonly id: string;
  readonly name: string;
  /** Fleet size, for the run's overall number. */
  readonly count?: number;
}

export interface WizardDeviceChoice {
  readonly kind: string;
  /** Policy name; defaults to the device kind's label. */
  readonly name?: string;
  readonly osVersion?: { readonly minimum?: string; readonly newest?: string };
  /** Fleet size, for the run's overall number. */
  readonly count?: number;
  readonly use?: "one-person" | "lending-pool" | "shared-room" | "display";
  /** Mode for this kind; the run's mode where absent. */
  readonly mode?: WizardMode;
  /** Departments that differ in some answers: one base policy and one package per department. None: one policy for the kind. */
  readonly departments?: readonly WizardDepartment[];
  /** Hardware, edition and join-state facts ("cellular": true, "edition": "Education"). */
  readonly facts?: Readonly<Record<string, string | boolean>>;
}

export interface WizardDevices {
  readonly kinds: readonly WizardDeviceChoice[];
  readonly serverRelease: string;
  readonly protectionNeed: ProtectionNeed;
  readonly protectionLevel: ProtectionLevel;
  /** Catalogues to answer, in the user's order; the order decides the recommendation where sources contradict. */
  readonly catalogues: readonly WizardCatalogueId[];
  readonly weights?: Readonly<Partial<Record<WizardCatalogueId, number>>>;
  /** Kinds that were chosen before, with their settings and departments; choosing one again restores them. */
  readonly removedKinds?: readonly WizardDeviceChoice[];
}

export interface WizardAnswer {
  /** An option id of the record, or one of UNIVERSAL_ANSWERS. */
  readonly answer: string;
  readonly value?: unknown;
  readonly reason?: string;
  readonly by: "user" | "default";
  /** Mode that defaulted the answer. */
  readonly mode?: WizardMode;
  /** Unit that gave the answer when it was not the item's own question (a bundle id or the linked item). */
  readonly via?: string;
}

/** The durable artifact of a run: the same file always gives the same archives and score. */
export interface WizardAnswersFile {
  readonly schemaVersion: 1;
  readonly devices: WizardDevices;
  readonly mode: WizardMode;
  /** Digests of the question catalogue the answers were given against. */
  readonly catalogDigests: Readonly<Record<string, string>>;
  /** Device kind id → item id → answer. */
  readonly answers: Readonly<Record<string, Readonly<Record<string, WizardAnswer>>>>;
  /** Device kind id → department id → item id → the department's answer where it differs from the kind's. */
  readonly departmentAnswers?: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, WizardAnswer>>>>>>;
  /** Device kind id → item id → the recorded outcome of a check on a device. */
  readonly verified?: Readonly<Record<string, Readonly<Record<string, WizardVerifiedMark>>>>;
  /** Taken out of the run by the user because the catalogue no longer knows them; never built or scored. */
  readonly setAside?: readonly WizardSetAsideAnswer[];
}

/** An answer or check mark that the catalogue or the devices no longer know, kept for reference. */
export interface WizardSetAsideAnswer {
  readonly kind: string;
  readonly department?: string;
  readonly item: string;
  readonly answer?: WizardAnswer;
  readonly verified?: WizardVerifiedMark;
}

/** A person's record that an item was checked on a device; `at` is a date, YYYY-MM-DD. */
export interface WizardVerifiedMark {
  readonly result: "pass" | "fail";
  readonly at: string;
  readonly device?: string;
  readonly note?: string;
}

/** One screen of step 2. */
export interface QuestionUnit {
  /** Bundle id, or the id of the first item of a linked group. */
  readonly id: string;
  readonly type: "bundle" | "group" | "item";
  readonly catalogue: WizardCatalogueId;
  readonly section: string;
  readonly askIn: WizardMode;
  /** Every (device kind, item) the unit answers. */
  readonly members: readonly { readonly kind: string; readonly item: string }[];
  /** Asked in the current mode; otherwise its members take their recommended answer. */
  readonly asked: boolean;
  readonly state: "open" | "answered" | "default";
}

export type WizardVerdict =
  | "met" | "met-by-default" | "attested" | "deviation" | "cannot-build" | "planned" | "not-in-place" | "unanswered" | "not-applicable";

export const VERDICT_POINTS: Readonly<Record<WizardVerdict, number>> = {
  met: 1, "met-by-default": 0.5, attested: 1, deviation: 0, "cannot-build": 0, planned: 0, "not-in-place": 0, unanswered: 0, "not-applicable": 0,
};
/** The overall number cannot exceed this while a mandatory item is not met. */
export const MANDATORY_UNMET_CAP = 0.5;

export interface ItemVerdict {
  readonly kind: string;
  readonly item: string;
  /** The department the verdict is for; absent on kinds without departments. */
  readonly department?: string;
  readonly catalogue: WizardCatalogueId;
  readonly strength: QuestionStrength;
  readonly verdict: WizardVerdict;
  readonly points: number;
  /** The device-check mark of the item; it counts as verified only on a met verdict. */
  readonly verified?: "pass" | "fail";
  readonly by?: "user" | "default";
  readonly reason?: string;
}

export interface ScoreCell {
  readonly applicable: number;
  readonly points: number;
  /** points ÷ applicable, 0 to 1; null when nothing applies. */
  readonly compliance: number | null;
  readonly byVerdict: Readonly<Partial<Record<WizardVerdict, number>>>;
  readonly byStrength: Readonly<Record<"mandatory" | "standard" | "optional", { readonly applicable: number; readonly points: number }>>;
  /** Points resting on the built file and on the user's word. */
  readonly builtPoints: number;
  readonly attestedPoints: number;
  /** Points of met items marked pass on a device, and the number of fail marks. */
  readonly verifiedPoints: number;
  readonly checksFailed: number;
  readonly defaults: { readonly answers: number; readonly pointsLost: number };
  readonly open: { readonly unanswered: number; readonly cannotBuild: number };
}

export interface WizardScore {
  readonly catalogDigests: Readonly<Record<string, string>>;
  readonly note: "This score describes the built policy files, not a device.";
  /** Row key (see scoreRowKey) → catalogue id → cell; "total" is the row and column total. */
  readonly cells: Readonly<Record<string, Readonly<Record<string, ScoreCell>>>>;
  readonly overall: Readonly<Record<string, { readonly value: number | null; readonly capped: boolean; readonly mandatoryUnmet: readonly string[] }>>;
  /** The run's number over the device kinds; the institution kind is left out. */
  readonly run: { readonly value: number | null; readonly capped: boolean };
  /** Grundschutz++ over the device kinds, over the institution, and over both. */
  readonly grundschutz: { readonly device: ScoreCell; readonly organization: ScoreCell; readonly whole: ScoreCell };
  /** User answers in the institution questionnaire against its number of records; filled whether or not the kind is chosen. */
  readonly institutionAnswered: { readonly answered: number; readonly total: number };
  readonly answers: { readonly user: number; readonly default: number };
  /** The ten answers that cost the most points, defaults first. */
  readonly costliest: readonly { readonly unit: string; /** Row key. */ readonly kind: string; readonly pointsLost: number; readonly by: "user" | "default"; readonly items: readonly string[] }[];
  readonly verdicts: readonly ItemVerdict[];
}

/** Why a score is lower than the answers suggest, from the total over the device kinds. */
export interface ScoreGap {
  readonly applicable: number;
  readonly compliance: number | null;
  /** Answered "comply", but no confirmed mapping to a Relution setting exists yet: nothing was built, no points. */
  readonly cannotBuild: number;
  /** The platform default is the asked state and the policy does not set it: half a point each. */
  readonly metByDefault: number;
  /** The user's own decisions that cost points: deviations, attestations answered planned or not in place. */
  readonly decided: number;
  readonly unanswered: number;
  readonly capped: boolean;
  /** Compliance of the same answers if every item that cannot be built or rests on a default were built and set. */
  readonly reachable: number | null;
}

/** Undefined once nothing is lost to unbuildable items, defaults or the cap, so a note built on it disappears by itself. */
export function scoreGap(score: WizardScore): ScoreGap | undefined {
  const cell = score.cells["total"]?.["total"];
  if (cell === undefined) return undefined;
  const count = (verdict: WizardVerdict): number => cell.byVerdict[verdict] ?? 0;
  const cannotBuild = count("cannot-build");
  const metByDefault = count("met-by-default");
  if (cannotBuild === 0 && metByDefault === 0 && !score.run.capped) return undefined;
  const gained = cannotBuild * (VERDICT_POINTS.met - VERDICT_POINTS["cannot-build"]) + metByDefault * (VERDICT_POINTS.met - VERDICT_POINTS["met-by-default"]);
  return {
    applicable: cell.applicable, compliance: cell.compliance, cannotBuild, metByDefault,
    decided: count("deviation") + count("planned") + count("not-in-place"), unanswered: count("unanswered"), capped: score.run.capped,
    reachable: cell.applicable === 0 ? null : (cell.points + gained) / cell.applicable,
  };
}
