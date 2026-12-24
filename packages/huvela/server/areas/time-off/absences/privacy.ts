/**
 * Processing Registry declarations of operation group `absences` of the `time-off` area. Spread
 * into the area's `privacy.ts`.
 *
 * Absence administration: absences, their segments and the Absence Timeline. Dates are `time`; the
 * type of a health absence, the treatment and the notes are `health_occupational`; who recorded a
 * row is `directory`. The basis is a legal obligation where the pack says so (the personnel record,
 * leave reporting) and the contract otherwise; kept with the personnel record after the end of the
 * relationship (`labour.records`). An access request gets the Person's absences with their
 * segments. No erase handler: the records are evidence of the employment and are never proposed for
 * disposal apart from the personnel record. Not legal advice.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeOffAbsence, timeOffAbsenceSegment, timeOffAbsenceState } from './schema';
import { privacy as termination } from './termination/privacy';
import { privacy as handoffs } from './handoffs/privacy';

/** A Person's absences and their segments, for an access request. */
async function exportAbsences(ctx: OperationContext, personId: Id): Promise<unknown> {
  const absences = await ctx.tx.select().from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.personId, personId)))
    .orderBy(asc(timeOffAbsence.startsOn));
  const ids = absences.map(row => row.id);
  const segments = ids.length === 0
    ? []
    : await ctx.tx.select().from(timeOffAbsenceSegment)
        .where(and(eq(timeOffAbsenceSegment.organizationId, ctx.organization.id), inArray(timeOffAbsenceSegment.absenceId, ids)))
        .orderBy(asc(timeOffAbsenceSegment.recordedAt));
  return absences.map(absence => ({
    id: absence.id,
    type: absence.typeCode,
    category: absence.category,
    state: absence.state,
    startsOn: absence.startsOn,
    endsOn: absence.endsOn,
    expectedEnd: absence.expectedEnd,
    actualReturnOn: absence.actualReturnOn,
    note: absence.note,
    segments: segments.filter(segment => segment.absenceId === absence.id).map(segment => ({
      startsOn: segment.startsOn,
      endsOn: segment.endsOn,
      quantity: segment.quantity,
      unit: segment.unit,
      treatment: segment.treatment,
      removed: segment.removed,
      recordedAt: segment.recordedAt,
    })),
  }));
}

export const privacy = [
  {
    activity: 'time-off.absence_administration',
    purposeKey: 'huvela.time_off.absences.privacy.administration',
    dataClasses: ['time', 'health_occupational', 'directory'],
    tables: [timeOffAbsence, timeOffAbsenceSegment, timeOffAbsenceState],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportAbsences,
  },
  ...termination,
  ...handoffs,
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
