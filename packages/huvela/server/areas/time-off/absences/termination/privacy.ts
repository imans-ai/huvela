/**
 * Processing Registry declaration of the termination part of operation group `absences`. Spread
 * into the group's `privacy.ts`. What the reaction to a termination did to a Person's absences and
 * requests: dates (`time`), the absence's type (`health_occupational`, as on the absence) and who
 * decided (`directory`). Kept with the absence administration it belongs to (`labour.records`); an
 * access request gets the Person's effects. No erase handler: it is part of the absences' evidence.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { timeOffTerminationEffect } from './schema';

async function exportEffects(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(timeOffTerminationEffect)
    .where(and(eq(timeOffTerminationEffect.organizationId, ctx.organization.id), eq(timeOffTerminationEffect.personId, personId)))
    .orderBy(asc(timeOffTerminationEffect.createdAt));
  return rows.map(row => ({
    subject: row.subjectKind,
    action: row.action,
    state: row.state,
    lastDay: row.lastDay,
    previousStartsOn: row.previousStartsOn,
    previousEndsOn: row.previousEndsOn,
    type: row.typeCode,
  }));
}

export const privacy = [
  {
    activity: 'time-off.termination_effects',
    purposeKey: 'huvela.time_off_changes.privacy.termination_effects',
    dataClasses: ['time', 'health_occupational', 'directory'],
    tables: [timeOffTerminationEffect],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportEffects,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
