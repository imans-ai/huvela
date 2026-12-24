/**
 * What the group gathers before it asks the Country Pack anything: the relationship, the pack's
 * vacation rules for its Legal Entity, the lot and what else holds it, the resolved Rule Parameters
 * and the days after each period's start from the calendar and the work pattern. Internal to the
 * group: commands and reads call it, nothing else does.
 *
 * Nothing here decides a rule: it only assembles the pack's `ProgrammingCheckInput`.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { calendarOfLegalEntity, calendarOfRelationship, isBusinessDay } from '../../../kernel/calendar';
import { portFor } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RuleParameter, resolveRuleParameter } from '../../../kernel/rules';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { relationshipsOf, relationshipsPeoplePort, traits } from '../../people';
import { entitlementRegimesPort } from '../entitlements/ports';
import { HOLDING_STATES } from './domain/states';
import { notFound } from './errors';
import { type RegimeLot, regimeLots, restDays } from './links';
import {
  type DayAheadFact, type ProgrammingCheckInput, type StudentFacts, type VacationLotFacts, type VacationRules, vacationAlertLeadDaysParameter,
  vacationNoticeDaysParameter, vacationRulesPort, vacationStartRestrictedDaysParameter,
} from './ports';
import { timeOffVacationPeriod, timeOffVacationProgramming } from './schema';

/** The relationship facts a programming needs, read through the people area's stable reads. */
export interface RelationshipFacts {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: string;
  readonly category: string;
  readonly accruesLeave: boolean;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/** "Today" in the time zone of a Legal Entity: what every date of the group is measured from. */
export async function todayFor(ctx: OperationContext, legalEntityId: Id): Promise<LocalDate> {
  const calendar = await calendarOfLegalEntity(ctx, { legalEntityId });
  return today(ctx.clock, calendar.timeZone);
}

/** The relationship, or `not_found`. */
export async function relationshipFacts(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<RelationshipFacts> {
  let view;
  try {
    view = await traits(ctx, { relationshipId, date: on });
  }
  catch (error) {
    if (HuvelaError.is(error) && error.code === 'not_found') throw notFound('employment_relationship');
    throw error;
  }
  const employment = await relationshipsPeoplePort.employment(ctx, { relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const all = await relationshipsOf(ctx, { personId: employment.personId });
  const row = all.find(item => item.id === relationshipId);
  return {
    id: relationshipId,
    personId: employment.personId,
    legalEntityId: employment.legalEntityId,
    kind: view.kind,
    category: view.category,
    accruesLeave: view.accruesLeave,
    start: row?.start ?? employment.start,
    end: row?.end ?? employment.end,
  };
}

/** The Country Pack's vacation rules for a Legal Entity on a date, or `null` where unsupported. */
export async function vacationRulesFor(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<VacationRules | null> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  try {
    return portFor(entity, vacationRulesPort, on);
  }
  catch (error) {
    if (HuvelaError.is(error) && error.code === 'unsupported') return null;
    throw error;
  }
}

/** The statutory Absence Type code a regime feeds (`br.vacation`), from the regime's declaration. */
export async function regimeTypeCode(ctx: OperationContext, input: { legalEntityId: Id; regimeCode: string; on: LocalDate }): Promise<string> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const declaration = portFor(entity, entitlementRegimesPort, input.on).regimes.find(regime => regime.code === input.regimeCode);
  if (!declaration) throw notFound('absence_type');
  return declaration.absenceTypeCode;
}

/** The lot of a regime a programming draws on, from the entitlements group. */
export async function lotOf(ctx: OperationContext, input: { relationshipId: Id; lotId: Id; asOf: LocalDate }): Promise<RegimeLot> {
  const lot = (await regimeLots(ctx, { relationshipId: input.relationshipId, asOf: input.asOf })).find(item => item.id === input.lotId);
  if (!lot) throw notFound('time_off_entitlement_lot');
  return lot;
}

/** Periods and days sold by the other programmings that still hold the same lot. */
export async function othersOnLot(ctx: OperationContext, input: { lotId: Id; except: Id | null }): Promise<{ periods: { startsOn: LocalDate; endsOn: LocalDate }[]; sold: number }> {
  const rows = await ctx.tx.select({ id: timeOffVacationProgramming.id, soldDays: timeOffVacationProgramming.soldDays })
    .from(timeOffVacationProgramming)
    .where(and(
      eq(timeOffVacationProgramming.organizationId, ctx.organization.id),
      eq(timeOffVacationProgramming.lotId, input.lotId),
      inArray(timeOffVacationProgramming.state, [...HOLDING_STATES]),
      ...(input.except ? [ne(timeOffVacationProgramming.id, input.except)] : []),
    ));
  if (rows.length === 0) return { periods: [], sold: 0 };
  const periods = await ctx.tx.select({ startsOn: timeOffVacationPeriod.startsOn, endsOn: timeOffVacationPeriod.endsOn })
    .from(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), inArray(timeOffVacationPeriod.programmingId, rows.map(row => row.id))));
  return { periods, sold: rows.reduce((sum, row) => sum + row.soldDays, 0) };
}

/** The lot as the pack reads it: the days it grants and the days still free for this programming. */
export function lotFacts(lot: RegimeLot, ownHeld: number): VacationLotFacts {
  return {
    regimeCode: lot.regimeCode,
    sequence: lot.sequence,
    earnFrom: lot.earnFrom,
    earnTo: lot.earnTo,
    availableFrom: lot.availableFrom,
    useBy: lot.useBy,
    state: lot.state,
    entitledDays: lot.earned,
    freeDays: lot.available + ownHeld,
  };
}

/** A resolved integer parameter, or the fallback when nothing resolves (the review keeps the statute as a floor). */
async function integerParameter(ctx: OperationContext, parameter: RuleParameter, relationshipId: Id, date: LocalDate, fallback: number): Promise<number> {
  try {
    const resolved = await resolveRuleParameter(ctx, { parameter, relationshipId, date });
    return resolved.status === 'resolved' && typeof resolved.value === 'number' ? resolved.value : fallback;
  }
  catch (error) {
    if (HuvelaError.is(error) && (error.code === 'unsupported' || error.code === 'not_found')) return fallback;
    throw error;
  }
}

/** The notice and start-restriction days for a relationship on a date (0 lets the pack's statutory floor decide). */
export async function programmingParameters(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<ProgrammingCheckInput['parameters']> {
  return {
    noticeDays: await integerParameter(ctx, vacationNoticeDaysParameter, relationshipId, date, 0),
    startRestrictedDays: await integerParameter(ctx, vacationStartRestrictedDaysParameter, relationshipId, date, 0),
  };
}

/** The first alert lead: the Company Policy, else 90 days. */
export const DEFAULT_ALERT_LEAD_DAYS = 90;

export async function alertLeadDays(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<number> {
  return integerParameter(ctx, vacationAlertLeadDaysParameter, relationshipId, date, DEFAULT_ALERT_LEAD_DAYS);
}

/**
 * The days after each period's start that the start restriction looks at: a holiday from the
 * relationship's calendar; the rest day from the work pattern when time tracking answers, else the
 * calendar's `labour` rest day marked `unknown` (only assumed), and a working day as `no`.
 */
export async function daysAhead(ctx: OperationContext, input: { relationshipId: Id; starts: readonly LocalDate[]; count: number }): Promise<DayAheadFact[][]> {
  const out: DayAheadFact[][] = [];
  for (const start of input.starts) {
    const days: DayAheadFact[] = [];
    if (input.count <= 0) {
      out.push(days);
      continue;
    }
    const calendar = await calendarOfRelationship(ctx, { relationshipId: input.relationshipId, date: start });
    const pattern = await restDays(ctx, { relationshipId: input.relationshipId, from: LocalDate.addDays(start, 1), to: LocalDate.addDays(start, input.count) });
    for (let offset = 1; offset <= input.count; offset++) {
      const date = LocalDate.addDays(start, offset);
      const reading = await isBusinessDay(ctx, { calendar, date, dayKind: 'labour' });
      if (reading.status !== 'found') {
        days.push({ date, holiday: false, restDay: 'unknown' });
        continue;
      }
      const holiday = reading.reasons.some(reason => reason.kind === 'holiday');
      const calendarRest = reading.reasons.some(reason => reason.kind === 'rest_day');
      const restDay: DayAheadFact['restDay'] = pattern === 'unknown'
        ? (calendarRest ? 'unknown' : 'no')
        : (pattern.get(date) ? 'yes' : 'no');
      days.push({ date, holiday, restDay });
    }
    out.push(days);
  }
  return out;
}

/** The pack's input for one programming, assembled. */
export async function checkInput(ctx: OperationContext, input: {
  relationship: RelationshipFacts;
  regimeCode: string;
  door: 'proposal' | 'employer';
  decidedOn: LocalDate;
  lot: RegimeLot | null;
  programmingId: Id | null;
  ownHeld: number;
  periods: readonly { startsOn: LocalDate; endsOn: LocalDate }[];
  soldDays: number;
  soldRequestedOn: LocalDate | null;
  noticeOn: LocalDate;
  student: StudentFacts | null;
}): Promise<ProgrammingCheckInput> {
  const periods = [...input.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));
  const parameters = await programmingParameters(ctx, input.relationship.id, periods[0]?.startsOn ?? input.decidedOn);
  const others = input.lot ? await othersOnLot(ctx, { lotId: input.lot.id, except: input.programmingId }) : { periods: [], sold: 0 };
  // The statute's two days are the floor whatever the parameter resolves to; look at enough days for either.
  const count = Math.max(parameters.startRestrictedDays, 2);
  return {
    regimeCode: input.regimeCode,
    door: input.door,
    decidedOn: input.decidedOn,
    lot: input.lot ? lotFacts(input.lot, input.ownHeld) : null,
    periods,
    otherPeriods: others.periods,
    soldDays: input.soldDays,
    soldAlready: others.sold,
    soldRequestedOn: input.soldRequestedOn,
    noticeOn: input.noticeOn,
    parameters,
    daysAhead: await daysAhead(ctx, { relationshipId: input.relationship.id, starts: periods.map(period => period.startsOn), count }),
    student: input.student,
    workedNotice: null,
  };
}

/** The line manager of a relationship today, as a Person (for notices), or `null`. */
export async function managerPersonOf(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<Id | null> {
  const manager = await people(ctx).managerOf(ctx, { relationshipId, on });
  if (!manager.relationshipId) return null;
  const employment = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
  return employment?.personId ?? null;
}
