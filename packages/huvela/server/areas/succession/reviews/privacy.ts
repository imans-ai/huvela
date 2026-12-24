/**
 * Processing Registry declarations of operation group `reviews` of the `succession` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, sql } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { scope } from '../access';
import { successionReview as r } from './schema';

export const privacy = [{ activity: 'succession.reviews', purposeKey: 'huvela.succession.privacy.planning', dataClasses: ['talent'],
  tables: [r], legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    const rows = await people(ctx).relationshipHistory(ctx, { personId });
    return ctx.tx.select({ date: r.date, state: r.state }).from(r).where(and(scope(ctx, r),
      sql`${r.discussedRelationshipIds} ?| array[${sql.join(rows.map(({ relationshipId }) => sql`${relationshipId}::text`), sql`, `)}]::text[]`));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
