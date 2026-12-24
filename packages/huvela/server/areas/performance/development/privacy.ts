/**
 * Processing Registry declarations of operation group `development` of the `performance` area:
 *
 * - `performance.development_plans`: Development Plans, their objectives and actions (Data Class
 *   `performance`). Legitimate interest; disposal proposed 5 years after completion or with the
 *   personnel record (a default listed for specialist validation). The export returns a Person's
 *   plans and the actions they own as a named mentor.
 *
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseDevelopmentPlans, exportDevelopmentPlans } from './records';
import { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

export const privacy = [
  {
    activity: 'performance.development_plans',
    purposeKey: 'huvela.performance.privacy.development_plans',
    dataClasses: ['performance'],
    tables: [performanceDevelopmentPlan, performanceDevelopmentObjective, performanceDevelopmentAction],
    legalBasis: 'legitimate_interest',
    retention: 'performance.development_plans',
    export: exportDevelopmentPlans,
    erase: eraseDevelopmentPlans,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
