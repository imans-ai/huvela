/**
 * Processing Registry declarations of operation group `cost` of the `compensation` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { compensationCostSnapshot, compensationLoadingAssumption, compensationPeopleBudgetLine, compensationPeopleBudgetVersion } from './schema';

export const privacy = [
  { activity: 'compensation.cost_snapshots', purposeKey: 'huvela.compensation.cost.snapshot_purpose', dataClasses: ['compensation', 'payroll_financial', 'directory'], tables: [compensationCostSnapshot, compensationLoadingAssumption], legalBasis: 'legitimate_interest', retention: 'labour.records' },
  { activity: 'compensation.people_budget', purposeKey: 'huvela.compensation.cost.budget_purpose', dataClasses: ['compensation_planning'], tables: [compensationPeopleBudgetLine, compensationPeopleBudgetVersion], legalBasis: 'legitimate_interest', retention: 'labour.records' },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
