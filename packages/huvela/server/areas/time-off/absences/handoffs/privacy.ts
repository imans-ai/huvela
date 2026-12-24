/**
 * Processing Registry declaration of the hand-off part of operation group `absences` ("Processing
 * Registry and retention": absence administration). Spread into the group's `privacy.ts`. A gap
 * classification and a compensatory day are about one person (`time`; a justified type and the note
 * are `health_occupational`); the change journal holds references and dates (`time` through the
 * absence it names). Kept with the personnel record (`labour.records`).
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { timeOffCompensatoryDay, timeOffGapClassification } from './schema';

async function exportHandoffs(ctx: OperationContext, personId: Id): Promise<unknown> {
  const gaps = await ctx.tx.select().from(timeOffGapClassification)
    .where(and(eq(timeOffGapClassification.organizationId, ctx.organization.id), eq(timeOffGapClassification.personId, personId)))
    .orderBy(asc(timeOffGapClassification.date));
  const days = await ctx.tx.select().from(timeOffCompensatoryDay)
    .where(and(eq(timeOffCompensatoryDay.organizationId, ctx.organization.id), eq(timeOffCompensatoryDay.personId, personId)));
  return {
    gapClassifications: gaps.map(row => ({ date: row.date, decision: row.decision, absenceId: row.absenceId, note: row.note })),
    compensatoryDays: days.map(row => ({ absenceIds: row.absenceIds, cancelledAt: row.cancelledAt })),
  };
}

export const privacy = [
  {
    activity: 'time-off.attendance_handoffs',
    purposeKey: 'huvela.time_off.handoffs.privacy.purpose',
    dataClasses: ['time', 'health_occupational', 'directory'],
    tables: [timeOffGapClassification, timeOffCompensatoryDay],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportHandoffs,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
