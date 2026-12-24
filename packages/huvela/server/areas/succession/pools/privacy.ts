/**
 * Processing Registry declarations of operation group `pools` of the `succession` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { scope } from '../access';
import { successionPool, successionPoolMembership as member } from './schema';

export const privacy = [{ activity: 'succession.pools', purposeKey: 'huvela.succession.privacy.planning', dataClasses: ['talent'],
  tables: [successionPool, member], legalBasis: 'legitimate_interest', retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select({ state: member.state, justification: member.justification, startedOn: member.startedOn,
    endedOn: member.endedOn }).from(member).where(and(scope(ctx, member), eq(member.personId, personId))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
