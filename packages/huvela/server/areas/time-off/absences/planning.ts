/**
 * Planning the segments of an absence (ADR 0032): the pack splits the stretch and answers each
 * segment's treatment; this file counts each segment's quantity in the type's unit and says how it
 * was counted.
 *
 * - Calendar days count every day; working days skip the days the calendar of the relationship's
 *   place of work says are not labour days, read through the calendar kernel. Until time tracking
 *   implements the work-pattern port, that calendar is the declared fallback and the basis says
 *   `assumed` when the place of work is unknown or a dataset is stale.
 * - Hours count an interval exactly; a whole or half day of an hours type counts a nominal day of
 *   eight hours, so its basis says `assumed`.
 * - An open end has no quantity yet.
 */
import { calendarOfRelationship, isBusinessDay } from '../../../kernel/calendar';
import { portFor } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { ResolvedAbsenceType } from '../types';
import { type Stretch, countDays, hoursOf } from './domain/segments';
import { type PlannedSegment, type Treatment, absenceTreatmentPort } from './ports';
import type { QuantityBasis } from './schema';

/** A segment ready to insert. */
export interface SegmentPlan extends Stretch {
  readonly kind: string;
  readonly treatment: Treatment;
  readonly quantity: string | null;
  readonly basis: QuantityBasis;
}

/** The nominal working day, until the Rule Parameter exists. */
const NOMINAL_DAY_HOURS = 8;

const isWeekday = (date: LocalDate) => LocalDate.dayOfWeek(date) <= 5;

async function workingDays(ctx: OperationContext, relationshipId: Id, stretch: Stretch): Promise<{ readonly isWorking: (date: LocalDate) => boolean; readonly assumed: boolean; readonly versions: readonly string[] }> {
  const end = stretch.endsOn;
  if (end === null) return { isWorking: () => true, assumed: false, versions: [] };
  const calendar = await calendarOfRelationship(ctx, { relationshipId, date: stretch.startsOn });
  const business = new Map<LocalDate, boolean>();
  const versions = new Set<string>();
  let assumed = calendar.fallback;
  for (let date = stretch.startsOn; date <= end; date = LocalDate.addDays(date, 1)) {
    const day = await isBusinessDay(ctx, { calendar, date, dayKind: 'labour' });
    if (day.status === 'found') {
      business.set(date, day.business);
      for (const pin of day.versions) versions.add(`${pin.key}@${pin.version}`);
    }
    else {
      assumed = true;
      business.set(date, isWeekday(date));
    }
  }
  return { isWorking: date => business.get(date) ?? isWeekday(date), assumed, versions: [...versions].sort() };
}

/** The quantity of one segment in the type's unit, with how it was counted. */
export async function quantityOf(ctx: OperationContext, input: { relationshipId: Id; type: ResolvedAbsenceType; stretch: Stretch }): Promise<{ readonly quantity: string | null; readonly basis: QuantityBasis }> {
  const { stretch } = input;
  const unit = input.type.attributes.unit;
  if (stretch.endsOn === null) return { quantity: null, basis: { method: 'open', days: 0, skipped: 0, calendarVersions: [] } };
  const half = stretch.dayPart === 'first_half' || stretch.dayPart === 'second_half';
  if (unit === 'hours') {
    if (stretch.dayPart === 'interval') return { quantity: hoursOf(stretch), basis: { method: 'counted', days: 1, skipped: 0, calendarVersions: [] } };
    if (half) return { quantity: String(NOMINAL_DAY_HOURS / 2), basis: { method: 'assumed', days: 1, skipped: 0, calendarVersions: [] } };
    const days = await workingDays(ctx, input.relationshipId, stretch);
    const counted = countDays(stretch, days.isWorking);
    return { quantity: String(counted.counted * NOMINAL_DAY_HOURS), basis: { method: 'assumed', days: counted.counted, skipped: counted.skipped, calendarVersions: days.versions } };
  }
  if (unit === 'calendar_days') {
    if (half) return { quantity: '0.5', basis: { method: 'counted', days: 1, skipped: 0, calendarVersions: [] } };
    const counted = countDays(stretch, () => true);
    return { quantity: String(counted.counted), basis: { method: 'counted', days: counted.counted, skipped: 0, calendarVersions: [] } };
  }
  const days = await workingDays(ctx, input.relationshipId, stretch);
  const counted = countDays(stretch, days.isWorking);
  const method = days.assumed ? 'assumed' : 'counted';
  if (half) return { quantity: counted.counted > 0 ? '0.5' : '0', basis: { method, days: counted.counted, skipped: counted.skipped, calendarVersions: days.versions } };
  return { quantity: String(counted.counted), basis: { method, days: counted.counted, skipped: counted.skipped, calendarVersions: days.versions } };
}

/**
 * The segments of an absence: the pack's split, each with its pinned treatment and its quantity.
 * A partial day is one segment with the stretch's day part.
 */
export async function planSegments(ctx: OperationContext, input: {
  readonly relationshipId: Id;
  readonly legalEntity: { readonly country: string };
  readonly type: ResolvedAbsenceType;
  readonly stretch: Stretch;
  readonly employerPaidDaysUsed?: number;
}): Promise<readonly SegmentPlan[]> {
  const { stretch, type } = input;
  const partialDay = stretch.dayPart !== 'full';
  const planned: readonly PlannedSegment[] = portFor(input.legalEntity, absenceTreatmentPort, stretch.startsOn).segments({
    type: { code: type.code, source: type.source, category: type.attributes.category, unit: type.attributes.unit, effects: type.effects },
    startsOn: stretch.startsOn,
    endsOn: stretch.endsOn,
    partialDay,
    employerPaidDaysUsed: input.employerPaidDaysUsed ?? 0,
  });
  const plans: SegmentPlan[] = [];
  for (const segment of planned) {
    const part: Stretch = partialDay
      ? { ...stretch, startsOn: segment.startsOn, endsOn: segment.endsOn }
      : { startsOn: segment.startsOn, endsOn: segment.endsOn, dayPart: 'full', startTime: null, endTime: null };
    const { quantity, basis } = await quantityOf(ctx, { relationshipId: input.relationshipId, type, stretch: part });
    const treatment: Treatment = type.pin ? { ...segment.treatment, pins: [...segment.treatment.pins, type.pin] } : segment.treatment;
    plans.push({ ...part, kind: segment.kind, treatment, quantity, basis });
  }
  return plans;
}
