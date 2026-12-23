/** Typed application use cases for Relution assessment and report publication. */
import { createRelutionAssessmentReport } from "./relution-assessment-report.js";
import type { RelutionAssessmentCompleteness, RelutionAssessmentOptions, RelutionAssessmentReport, RelutionAssessmentScope, RelutionDeviceSummary, RelutionReportPaths } from "../contracts/relution-assessment.js";

export interface RelutionAssessmentStore {
  remember(report: RelutionAssessmentReport): string;
  find(assessmentId: string): RelutionAssessmentReport | undefined;
}

export interface RelutionReportWriter {
  write(report: RelutionAssessmentReport): RelutionReportPaths;
}

export class RelutionAssessmentUnavailableError extends Error {
  constructor() {
    super("Relution assessment is unavailable or expired");
    this.name = "RelutionAssessmentUnavailableError";
  }
}

export function runRelutionAssessment(
  input: {
    readonly baseUrl: string;
    readonly devices: readonly RelutionDeviceSummary[];
    readonly options: RelutionAssessmentOptions;
    readonly completeness: RelutionAssessmentCompleteness;
    readonly scope?: RelutionAssessmentScope | undefined;
  },
  assessments: RelutionAssessmentStore,
): { readonly report: RelutionAssessmentReport; readonly assessmentId: string } {
  const report = createRelutionAssessmentReport(input.baseUrl, [...input.devices], input.options, input.completeness, input.scope);
  return { report, assessmentId: assessments.remember(report) };
}

export function writeRelutionAssessmentReport(
  assessmentId: string,
  dependencies: { readonly assessments: RelutionAssessmentStore; readonly writer: RelutionReportWriter },
): RelutionReportPaths {
  const report = dependencies.assessments.find(assessmentId);
  if (report === undefined) throw new RelutionAssessmentUnavailableError();
  return dependencies.writer.write(report);
}
