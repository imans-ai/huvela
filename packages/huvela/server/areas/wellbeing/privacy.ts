import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import { wellbeingEnrolment } from './schema';

/** Explicit enrolment provides consent. Scheduler and read-time cutoff enforce 90 days. */
export const privacy = [{
  activity: 'wellbeing.roster', purposeKey: 'huvela.wellbeing.roster', dataClasses: ['directory'],
  tables: [wellbeingEnrolment], legalBasis: 'consent', retention: 'wellbeing.roster',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
