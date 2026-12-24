/**
 * Processing Registry declarations of operation group `nominations` of the `succession` area.
 * Spread into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { scope } from '../access';
import { successionNomination as n } from './schema';

export const privacy = [{ activity: 'succession.nominations', purposeKey: 'huvela.succession.privacy.planning', dataClasses: ['talent'],
  tables: [n], legalBasis: 'legitimate_interest', retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select({ state: n.state, readiness: n.readiness, justification: n.justification,
    createdAt: n.createdAt, reviewBy: n.reviewBy }).from(n).where(and(scope(ctx, n), eq(n.personId, personId))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
