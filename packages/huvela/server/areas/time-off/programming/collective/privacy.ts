/**
 * Processing Registry declaration of the Collective Absence part of operation group `programming`
 * ("Processing Registry and retention": absence administration). Spread into the group's
 * `privacy.ts`. A member row says that a person was in a shutdown and how (`time`); the Collective
 * Absence names the Host User who prepared it (`directory`). Kept with the personnel record
 * (`labour.records`); an access request gets the Person's member rows. No erase handler.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { timeOffCollectiveAbsence, timeOffCollectiveMember } from './schema';

async function exportOf(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(timeOffCollectiveMember)
    .where(and(eq(timeOffCollectiveMember.organizationId, ctx.organization.id), eq(timeOffCollectiveMember.personId, personId)))
    .orderBy(asc(timeOffCollectiveMember.appliedAt));
  return {
    collectiveAbsences: rows.map(row => ({
      collectiveAbsenceId: row.collectiveAbsenceId,
      outcome: row.outcome,
      proportional: row.proportional,
      paidLeaveDays: row.paidLeaveDays,
      absenceIds: row.absenceIds,
      appliedAt: row.appliedAt,
    })),
  };
}

export const privacy = [
  {
    activity: 'time-off.collective_absences',
    purposeKey: 'huvela.time_off_collective.privacy.collective_absences',
    dataClasses: ['time', 'directory'],
    tables: [timeOffCollectiveMember, timeOffCollectiveAbsence],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportOf,
  },
] as const;
