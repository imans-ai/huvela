/**
 * Vacation at a termination: `settlement` returns days per lot, never amounts, for offboarding to
 * read before a termination is approved and for payroll to pin; the Country Pack classifies each
 * lot (vested and unused, overdue with its late days, proportional, forfeited, unknown) and
 * interprets the reason class. Offboarding supplies the legal end, already projected by the notice
 * period. `vacationTerminationCheck` lists the programmed vacation a termination on a day would
 * cut. With the opening state missing, the reading says `unknown` instead of a zero.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { DatasetPin } from '../../../kernel/country';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { timeOffAbsence } from '../absences/schema';
import { authorizeAbout } from '../entitlements/access';
import { HOLDING_STATES } from './domain/states';
import { refuse } from './errors';
import { relationshipFacts, todayFor, vacationRulesFor } from './facts';
import { regimeLots } from './links';
import { vacationAnchor } from './opening';
import type { SettledLot, SettlementReasonClass } from './ports';
import { timeOffVacationPeriod, timeOffVacationProgramming } from './schema';

export interface SettlementView {
  readonly status: 'settled' | 'unknown' | 'unsupported';
  readonly relationshipId: Id;
  readonly legalEnd: LocalDate;
  readonly reasonClass: SettlementReasonClass;
  readonly lots: readonly SettledLot[];
  /** Copy keys of what stops a complete reading (the opening state is missing, a lot waits for review). */
  readonly blockers: readonly string[];
  readonly pins: readonly DatasetPin[];
  readonly asOf: LocalDate;
}

/** The unjustified absences the replay counted in a lot, read from its basis. */
function unjustifiedOf(basis: readonly { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }[]): number {
  const line = basis.find(item => item.key.endsWith('.band'));
  const value = line?.params?.unjustified;
  return typeof value === 'number' ? value : 0;
}

export const settlement = defineQuery('time-off.settlement', async (ctx, input: { relationshipId: Id; legalEnd: LocalDate; reasonClass: SettlementReasonClass; asOf?: LocalDate | null }): Promise<SettlementView> => {
  const relationship = await relationshipFacts(ctx, input.relationshipId, input.legalEnd);
  await authorizeAbout(ctx, { capability: 'huvela.time_off.view', relationship });
  const asOf = input.asOf ?? await todayFor(ctx, relationship.legalEntityId);
  const base = { relationshipId: relationship.id, legalEnd: input.legalEnd, reasonClass: input.reasonClass, asOf };
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, input.legalEnd);
  if (!rules) return { ...base, status: 'unsupported', lots: [], blockers: [], pins: [] };
  const lots = (await regimeLots(ctx, { relationshipId: relationship.id, asOf: LocalDate.max(asOf, input.legalEnd) })).filter(lot => rules.regimes.includes(lot.regimeCode));
  const regimeCode = lots[0]?.regimeCode ?? rules.regimes[0];
  if (!regimeCode) return { ...base, status: 'unsupported', lots: [], blockers: [], pins: [] };
  const anchored = await vacationAnchor(ctx, { relationshipId: relationship.id, regimeCode });
  // Lots exist only from the replay; with neither history nor opening state nothing is invented.
  const openingComplete = lots.length > 0 || anchored !== null;
  const blockers: string[] = [];
  if (!openingComplete) blockers.push('huvela.time_off_programming.settlement.blockers.opening_missing');
  if (lots.some(lot => lot.state === 'needs_review')) blockers.push('huvela.time_off_programming.settlement.blockers.lot_needs_review');
  const reading = rules.settle({
    regimeCode,
    legalEnd: input.legalEnd,
    reasonClass: input.reasonClass,
    openingComplete,
    lots: lots.map(lot => ({
      key: lot.key,
      sequence: lot.sequence,
      earnFrom: lot.earnFrom,
      earnTo: lot.earnTo,
      useBy: lot.useBy,
      state: lot.state,
      entitledDays: lot.earned,
      // Scheduled days after the legal end are cancelled by the termination reaction; until then they still count as programmed.
      takenDays: lot.taken + lot.scheduled,
      soldDays: lot.sold,
      unjustifiedDays: unjustifiedOf(lot.basis),
    })),
  });
  if (reading.status === 'unsupported') return { ...base, status: 'unsupported', lots: [], blockers, pins: [] };
  if (reading.status === 'stale_dataset') throw refuse('domain_rule_violated', 'stale_dataset', null, { key: reading.key, coverageUntil: reading.coverageUntil });
  return { ...base, status: openingComplete && blockers.length === 0 ? 'settled' : 'unknown', lots: reading.lots, blockers, pins: reading.pins };
});

export interface TerminationVacationCheck {
  /** Programmed periods that start after the last day: cancelled when the termination is applied. */
  readonly cancelled: readonly { readonly programmingId: Id; readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
  /** A period that straddles the last day: truncated when the termination is applied. */
  readonly truncated: readonly { readonly programmingId: Id; readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
}

export const vacationTerminationCheck = defineQuery('time-off.vacationTerminationCheck', async (ctx, input: { relationshipId: Id; lastDay: LocalDate }): Promise<TerminationVacationCheck> => {
  const relationship = await relationshipFacts(ctx, input.relationshipId, input.lastDay);
  await authorizeAbout(ctx, { capability: 'huvela.time_off.view', relationship });
  const programmings = await ctx.tx.select({ id: timeOffVacationProgramming.id }).from(timeOffVacationProgramming)
    .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), eq(timeOffVacationProgramming.relationshipId, relationship.id), inArray(timeOffVacationProgramming.state, [...HOLDING_STATES])));
  if (programmings.length === 0) return { cancelled: [], truncated: [] };
  const periods = await ctx.tx.select().from(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), inArray(timeOffVacationPeriod.programmingId, programmings.map(row => row.id))));
  const absenceIds = periods.flatMap(period => period.absenceId ? [period.absenceId] : []);
  const absences = absenceIds.length
    ? await ctx.tx.select().from(timeOffAbsence).where(and(
        eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, absenceIds),
      ))
    : [];
  // Confirmed programming keeps its original evidence. The absence and its ledger are the
  // standing facts after the termination reaction has cancelled or truncated the period.
  const standing = periods.flatMap((period) => {
    const absence = absences.find(row => row.id === period.absenceId);
    if (absence?.state === 'cancelled') return [];
    return [{ programmingId: period.programmingId, startsOn: absence?.startsOn ?? period.startsOn, endsOn: absence?.endsOn ?? period.endsOn }];
  });
  return {
    cancelled: standing.filter(period => period.startsOn > input.lastDay),
    truncated: standing.filter(period => period.startsOn <= input.lastDay && period.endsOn > input.lastDay),
  };
});
