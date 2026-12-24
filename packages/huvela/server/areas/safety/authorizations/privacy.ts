/**
 * Processing Registry declarations of operation group `authorizations` of the `safety` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { tenant } from '../exposure/store';
import { safetyAuthorization } from './schema';

export const privacy = [{
  activity: 'safety.authorizations', purposeKey: 'huvela.safety.nav.authorizations', dataClasses: ['employment'],
  legalBasis: 'legal_obligation', retention: 'occupational_health.exposure', tables: [safetyAuthorization],
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select().from(safetyAuthorization).where(and(tenant(ctx, safetyAuthorization), eq(safetyAuthorization.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
