/** Browser-safe package entry point for bundler consumers such as the workbench. */
export type { CampusWeaveEvidence, CampusWeaveMapping, CampusWeaveProfile, CampusWeaveProject } from "./campusweave.js";
export { MAX_PROJECT_LABEL_LENGTH } from "../contracts/campusweave.js";
export type {
  AssuranceApplicabilityContext,
  AssuranceCatalogBundle,
  AssuranceCatalogLoadResult,
  AssuranceConflictDecision,
  AssuranceParameter,
  AssurancePreset,
  AssuranceRecommendation,
  AssuranceReviewReceipt,
  AssuranceSelection,
  AssuranceSelectionExclusion,
  AssuranceSelectionPreview,
  AssuranceSelectionRequest,
  AssuranceSnapshotIndex,
  AssuranceSource,
  BaselineTemplateOption,
  BaselineTemplateOptionsResponse,
  RecommendationSource,
} from "./assurance.js";
export { canonicalJson } from "../platform/serialization/canonical-json-text.js";
export {
  ATTESTED_ELSEWHERE,
  DEFAULT_CATALOGUE_WEIGHTS,
  DEPARTMENT_ID_PATTERN,
  INSTITUTION_KIND,
  MANDATORY_UNMET_CAP,
  scoreGap,
  scoreRowKey,
  WIZARD_MODES,
} from "../assurance/question-contracts.js";
export type {
  ProtectionLevel,
  ProtectionNeed,
  QuestionBundle,
  QuestionCatalog,
  QuestionParameter,
  QuestionRecord,
  QuestionSet,
  QuestionUnit,
  ScoreCell,
  WizardAnswer,
  WizardAnswersFile,
  WizardCatalogueId,
  WizardDepartment,
  WizardDeviceChoice,
  WizardDeviceKind,
  WizardMode,
  WizardScore,
  WizardVerifiedMark,
} from "../assurance/question-contracts.js";
export type { UnitResponse } from "../assurance/question-session.js";
export {
  answerForDepartment,
  answerUnit,
  applyDefaults,
  chosenBenchmark,
  createEmptyAnswersFile,
  pickChoices,
  questionUnits,
  splitOpenItems,
  validateAnswersFile,
} from "../assurance/question-session.js";
export { setAsideUnknownAnswers, toggleDeviceKind } from "../assurance/answers-upkeep.js";
