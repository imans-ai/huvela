/**
 * Processing Registry declarations of operation group `formalities` of the `time-off` area
 * ("Processing Registry and retention": absence administration). Spread into the area's
 * `privacy.ts`. A Formality's code may reveal a health fact (`health_occupational`); it is kept
 * with the personnel record (`labour.records`), under the legal obligation the pack names.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeOffFormality } from './schema';

async function exportFormalities(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(timeOffFormality)
    .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), eq(timeOffFormality.personId, personId)))
    .orderBy(asc(timeOffFormality.createdAt));
  return rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'organizationId' && key !== 'completedBy')));
}

async function eraseFormalities(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(timeOffFormality).where(and(
    eq(timeOffFormality.organizationId, ctx.organization.id),
    eq(timeOffFormality.personId, personId),
    eq(timeOffFormality.legalEntityId, scope.legalEntityId),
  ));
}

export const privacy = [
  {
    activity: 'time-off.formalities',
    purposeKey: 'huvela.time_off.formalities.purposes.formalities',
    dataClasses: ['health_occupational'],
    tables: [timeOffFormality],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportFormalities,
    erase: eraseFormalities,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
