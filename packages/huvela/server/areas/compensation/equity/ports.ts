import { type DatasetResult, type JsonValue, definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';

export interface ReportingWorker {
  readonly kind: string;
  readonly workerCategory: string | null;
  readonly establishment: string | null;
}

export interface ReportingEligibility {
  readonly state: 'required' | 'not_required' | 'needs_review';
  readonly counted: number;
  readonly entityWatch: boolean;
}

export type ReportingCalendar = {
  readonly referenceOn: string;
  readonly questionnaireDueOn: string;
  readonly publicationDueOn: string | null;
};

export type ReportingQuestionnaire = { readonly questions: readonly string[] };

export interface EquityReportingPort {
  eligibility(establishment: string, workforce: readonly ReportingWorker[]): ReportingEligibility;
  calendar(on: LocalDate): DatasetResult<ReportingCalendar>;
  questionnaire(on: LocalDate): DatasetResult<ReportingQuestionnaire>;
  previewSpec(): JsonValue;
  actionPlanDueOn(notifiedOn: LocalDate): LocalDate;
}

export const equityReportingPort = definePort<EquityReportingPort>({
  name: 'compensation.equityReporting',
  statutory: true,
  labelKey: 'huvela.compensation.equity.reporting',
});
