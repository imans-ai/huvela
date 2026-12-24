/**
 * The personal data the `periods` kernel module holds, as Processing Registry declarations. Read
 * by the composition root.
 *
 * Period Locks, the streams they watch and Period Impacts name their subjects and the Host Users
 * who closed, reopened or resolved them, and the demo Timeline names who recorded each row. The values a lock pinned stay in the owners'
 * Timeline tables and are declared by those owners. Retention follows the closed artifacts the
 * locks explain (payroll and time records are kept for their legal periods of proof); the privacy
 * kernel resolves the code below. There is no erase handler: the rows leave only by disposal.
 */
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { periodDemoFact, periodImpact, periodLock, periodLockWatch } from './schema';

export const privacy = [
  {
    activity: 'periods.locks',
    purposeKey: 'huvela.periods.privacy.locks',
    dataClasses: ['directory'],
    tables: [periodLock, periodLockWatch, periodImpact, periodDemoFact],
    legalBasis: 'legal_obligation',
    retention: 'periods.locks',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
