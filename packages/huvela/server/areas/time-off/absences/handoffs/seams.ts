/**
 * The seams of the hand-offs to the other groups of the area, so that only this file adapts when
 * they change:
 *
 * - vacation grants from the programming tables (`time_off_vacation_programming`,
 *   `time_off_vacation_period`): confirmed programmings with periods in the range;
 * - cash-outs from the entitlements ledger (`time_off_ledger_entry` of kind `cash_out`).
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { timeOffLedgerEntry } from '../../entitlements/schema';
import { timeOffVacationPeriod, timeOffVacationProgramming } from '../../programming/schema';

export interface VacationGrantPeriod {
  readonly sequence: number;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly days: number;
  /** The period's days in each calendar month (`2027-01`), for the competence they fall in. */
  readonly daysPerMonth: readonly { readonly month: string; readonly days: number }[];
  /** Days taken after the lot's deadline: payroll decides the double. */
  readonly lateDays: number;
  /** The payment's deadline (two days before the start, brought to a banking day). */
  readonly payBy: LocalDate;
  readonly absenceId: Id | null;
}

export interface VacationGrantFact {
  readonly programmingId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly lotId: Id | null;
  readonly lotSequence: number | null;
  readonly periods: readonly VacationGrantPeriod[];
  readonly soldDays: number;
  /** The period (1-based) the days sold are paid with. */
  readonly soldWithPeriod: number;
  readonly thirteenthAdvance: boolean;
}

export interface CashOutFact {
  readonly entryId: Id;
  readonly lotId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  /** Positive quantity sold, in the lot's unit. */
  readonly quantity: string;
  readonly effectiveOn: LocalDate;
}

function daysPerMonth(startsOn: LocalDate, endsOn: LocalDate): { month: string; days: number }[] {
  const out: { month: string; days: number }[] = [];
  for (let date = startsOn; date <= endsOn; date = LocalDate.addDays(date, 1)) {
    const month = date.slice(0, 7);
    const last = out[out.length - 1];
    if (last && last.month === month) last.days += 1;
    else out.push({ month, days: 1 });
  }
  return out;
}

/** Confirmed vacation programmings of a Legal Entity with a period in the range. */
export async function vacationGrantsOf(ctx: OperationContext, input: { legalEntityId: Id; from: LocalDate; to: LocalDate }): Promise<readonly VacationGrantFact[]> {
  const periods = await ctx.tx.select().from(timeOffVacationPeriod)
    .where(and(
      eq(timeOffVacationPeriod.organizationId, ctx.organization.id),
      eq(timeOffVacationPeriod.legalEntityId, input.legalEntityId),
      lte(timeOffVacationPeriod.startsOn, input.to),
      gte(timeOffVacationPeriod.endsOn, input.from),
    ));
  const ids = [...new Set(periods.map(period => period.programmingId))];
  if (ids.length === 0) return [];
  const programmings = await ctx.tx.select().from(timeOffVacationProgramming)
    .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), inArray(timeOffVacationProgramming.id, ids), eq(timeOffVacationProgramming.state, 'confirmed')));
  return programmings.map(programming => ({
    programmingId: programming.id,
    relationshipId: programming.relationshipId,
    personId: programming.personId,
    lotId: programming.lotId,
    lotSequence: programming.lotSequence,
    periods: periods
      .filter(period => period.programmingId === programming.id)
      .sort((a, b) => a.sequence - b.sequence)
      .map(period => ({
        sequence: period.sequence,
        startsOn: period.startsOn,
        endsOn: period.endsOn,
        days: period.days,
        daysPerMonth: daysPerMonth(period.startsOn, period.endsOn),
        lateDays: period.lateDays,
        payBy: period.payBy,
        absenceId: period.absenceId,
      })),
    soldDays: programming.soldDays,
    soldWithPeriod: programming.soldWithPeriod,
    thirteenthAdvance: programming.thirteenthAdvance,
  }));
}

/** The cash-out entries of a Legal Entity in the range, as recorded by an instant when asked. */
export async function cashOutsOf(ctx: OperationContext, input: { legalEntityId: Id; from: LocalDate; to: LocalDate; asKnownAt: Instant | null }): Promise<readonly CashOutFact[]> {
  const rows = await ctx.tx.select().from(timeOffLedgerEntry)
    .where(and(
      eq(timeOffLedgerEntry.organizationId, ctx.organization.id),
      eq(timeOffLedgerEntry.legalEntityId, input.legalEntityId),
      eq(timeOffLedgerEntry.kind, 'cash_out'),
      gte(timeOffLedgerEntry.effectiveOn, input.from),
      lte(timeOffLedgerEntry.effectiveOn, input.to),
    ));
  return rows
    .filter(row => input.asKnownAt === null || row.createdAt <= input.asKnownAt)
    .map(row => ({
      entryId: row.id,
      lotId: row.lotId,
      relationshipId: row.relationshipId,
      personId: row.personId,
      quantity: row.quantity.startsWith('-') ? row.quantity.slice(1) : row.quantity,
      effectiveOn: row.effectiveOn,
    }));
}
