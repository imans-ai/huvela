/**
 * Processing Registry declarations of operation group `programming` of the `time-off` area. Spread
 * into the area's `privacy.ts`.
 *
 * Vacation programming, its periods, the exceptions decided, the 13th-advance election and the
 * opening state are entitlement accounting: `time` data held as payroll evidence. The notice and the
 * agreements are Documents (documents kernel); their Acceptances are that kernel's.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  timeOffBrThirteenthAdvanceElection, timeOffProgrammingException, timeOffVacationOpening, timeOffVacationPeriod, timeOffVacationProgramming,
} from './schema';
import { privacy as collective } from './collective/privacy';

async function exportOf(ctx: OperationContext, personId: Id) {
  const programmings = await ctx.tx.select().from(timeOffVacationProgramming)
    .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), eq(timeOffVacationProgramming.personId, personId)));
  const periods = await ctx.tx.select().from(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), eq(timeOffVacationPeriod.personId, personId)));
  const elections = await ctx.tx.select().from(timeOffBrThirteenthAdvanceElection)
    .where(and(eq(timeOffBrThirteenthAdvanceElection.organizationId, ctx.organization.id), eq(timeOffBrThirteenthAdvanceElection.personId, personId)));
  return {
    programmings: programmings.map(row => ({ id: row.id, state: row.state, door: row.door, soldDays: row.soldDays, thirteenthAdvance: row.thirteenthAdvance, noticeOn: row.noticeOn })),
    periods: periods.map(row => ({ programmingId: row.programmingId, startsOn: row.startsOn, endsOn: row.endsOn, days: row.days, lateDays: row.lateDays })),
    thirteenthAdvanceElections: elections.map(row => ({ year: row.year, requestedOn: row.requestedOn, state: row.state })),
  };
}

export const privacy = [
  {
    activity: 'time-off.vacation_programming',
    purposeKey: 'huvela.time_off_programming.privacy.vacation_programming',
    dataClasses: ['time', 'directory'],
    tables: [timeOffVacationProgramming, timeOffVacationPeriod, timeOffProgrammingException, timeOffBrThirteenthAdvanceElection, timeOffVacationOpening],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportOf,
  },
  ...collective,
] as const;
