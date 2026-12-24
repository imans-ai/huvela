/**
 * The Expected Day resolved on demand for many relationships at once: the reads other areas bind to
 * (`expectedDay`, `expectedDays`, `arrangement`, `workPattern`) and the loader the results group
 * computes with.
 *
 * Set-based: one query for the Arrangement rows of every relationship over the range, one for the
 * schedule versions, one for the template versions, one for the Crews, one batched people read per
 * distinct work-setting row, one calendar year per Establishment and year, one call to each
 * registered source (absences, Planned Shifts). Nothing is materialised for the future.
 *
 * These reads do not go through the access kernel: like people's `facts`, they are for other
 * areas' entry points, which decide access for their own subject. Screens reach Expected Days
 * through the results group's lens queries.
 */
import { and, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { calendarYear } from '../../../kernel/calendar';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeZoneFor } from '../../../kernel/structure';
import { LocalDate, type TimeZone } from '../../../kernel/time';
import { factsMany, traitsMany } from '../../people';
import { refuse } from './kinds';
import {
  type AbsenceAnswer, type ArrangementView, type ExpectedDay, type PlannedShift, resolveExpectedDay,
} from './domain/expected';
import type { ScheduleContent, ShiftTemplateContent } from './domain/schedules';
import { templatesOf } from './domain/schedules';
import { registeredAbsenceSource, registeredPlannedShiftSource } from './ports';
import type { ArrangementFact } from './fact-group';
import { worktimeArrangement, worktimeCrew, worktimeScheduleVersion, worktimeShiftTemplateVersion } from './schema';

/** The longest range one call may resolve. */
export const MAX_RANGE_DAYS = 400;

export interface ArrangementRow extends ArrangementFact {
  readonly scheduleVersionId: Id;
  readonly id: Id;
  readonly subjectId: Id;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
}

/** The dates from `from` to `to`, both included. */
export function datesOf(from: LocalDate, to: LocalDate): LocalDate[] {
  const days = LocalDate.daysBetween(from, to);
  if (days < 0) throw refuse('invalid_input', 'range_order', ['to']);
  if (days >= MAX_RANGE_DAYS) throw refuse('invalid_input', 'range_too_long', ['to'], { max: MAX_RANGE_DAYS });
  return Array.from({ length: days + 1 }, (_, index) => LocalDate.addDays(from, index));
}

/** Every believed Arrangement row of the relationships that overlaps the range. */
async function arrangementRows(ctx: OperationContext, relationshipIds: readonly Id[], from: LocalDate, to: LocalDate): Promise<Map<Id, ArrangementRow[]>> {
  const rows = await ctx.tx.select().from(worktimeArrangement).where(and(
    eq(worktimeArrangement.organizationId, ctx.organization.id),
    inArray(worktimeArrangement.subjectId, [...relationshipIds]),
    isNull(worktimeArrangement.supersededAt),
    lte(worktimeArrangement.validFrom, to),
    or(isNull(worktimeArrangement.validTo), gt(worktimeArrangement.validTo, from)),
  ));
  const out = new Map<Id, ArrangementRow[]>();
  for (const row of rows) {
    const list = out.get(row.subjectId) ?? [];
    list.push({
      id: row.id,
      subjectId: row.subjectId,
      validFrom: row.validFrom,
      validTo: row.validTo,
      scheduleVersionId: row.scheduleVersionId,
      crewId: row.crewId,
      anchorDate: row.anchorDate,
      controlMode: row.controlMode,
      controlBasis: row.controlBasis ?? null,
      regimeBasis: row.regimeBasis ?? null,
      hourBankPlanVersionId: row.hourBankPlanVersionId,
      hourBankBasis: row.hourBankBasis ?? null,
      timeZone: row.timeZone,
    });
    out.set(row.subjectId, list);
  }
  return out;
}

const rowOn = (rows: readonly ArrangementRow[] | undefined, date: LocalDate): ArrangementRow | null =>
  rows?.find(row => row.validFrom <= date && (row.validTo === null || date < row.validTo)) ?? null;

/** Schedule versions and the template versions their cycles pin. */
async function catalogueOf(ctx: OperationContext, scheduleVersionIds: readonly Id[], extraTemplates: readonly Id[] = []): Promise<{ schedules: Map<Id, ScheduleContent>; templates: Map<Id, ShiftTemplateContent> }> {
  const schedules = new Map<Id, ScheduleContent>();
  if (scheduleVersionIds.length > 0) {
    const rows = await ctx.tx.select({ id: worktimeScheduleVersion.id, content: worktimeScheduleVersion.content }).from(worktimeScheduleVersion)
      .where(and(eq(worktimeScheduleVersion.organizationId, ctx.organization.id), inArray(worktimeScheduleVersion.id, [...new Set(scheduleVersionIds)])));
    for (const row of rows) schedules.set(row.id, row.content);
  }
  const templateIds = [...new Set([...[...schedules.values()].flatMap(templatesOf), ...extraTemplates])];
  const templates = new Map<Id, ShiftTemplateContent>();
  if (templateIds.length > 0) {
    const rows = await ctx.tx.select({ id: worktimeShiftTemplateVersion.id, content: worktimeShiftTemplateVersion.content }).from(worktimeShiftTemplateVersion)
      .where(and(eq(worktimeShiftTemplateVersion.organizationId, ctx.organization.id), inArray(worktimeShiftTemplateVersion.id, templateIds)));
    for (const row of rows) templates.set(row.id, row.content);
  }
  return { schedules, templates };
}

/** Where each relationship works on each date: the Legal Entity, the Establishment and the Work Location. */
interface Placement {
  readonly legalEntityId: Id;
  readonly personId: Id;
  readonly establishmentId: Id | null;
  readonly workLocationId: Id | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

interface WorkSettingValue {
  readonly establishmentId: Id;
  readonly workLocationId: Id | null;
}

/** A work setting reading as the people area's `facts` answers it. */
interface WorkSettingReading {
  readonly state: string;
  readonly value?: WorkSettingValue;
  readonly to?: LocalDate | null;
  readonly knownFrom?: LocalDate | null;
}

/**
 * The work settings over the range, read once per distinct row (a transfer adds a read for the
 * person who moved; a relationship that starts inside the range is read again from its start).
 */
async function placements(ctx: OperationContext, relationshipIds: readonly Id[], from: LocalDate, to: LocalDate): Promise<Map<Id, Placement[]>> {
  const out = new Map<Id, Placement[]>();
  let pending = [...relationshipIds];
  const cursor = new Map<Id, LocalDate>(relationshipIds.map(id => [id, from]));
  for (let round = 0; pending.length > 0 && round < 32; round++) {
    const byDate = new Map<LocalDate, Id[]>();
    for (const id of pending) {
      const on = cursor.get(id) ?? from;
      byDate.set(on, [...(byDate.get(on) ?? []), id]);
    }
    const next: Id[] = [];
    for (const [on, ids] of byDate) {
      const views = await factsMany(ctx, { relationshipIds: ids, date: on, groups: ['work_setting'] });
      for (const id of ids) {
        const view = views.get(id);
        if (!view) continue;
        const reading = view.groups.work_setting as WorkSettingReading | undefined;
        const known = reading?.state === 'known' && reading.value ? reading.value : null;
        const until = reading?.state === 'known'
          ? reading.to ?? null
          : reading?.state === 'unknown' && reading.knownFrom && LocalDate.isAfter(reading.knownFrom, on) ? reading.knownFrom : null;
        out.set(id, [...(out.get(id) ?? []), {
          legalEntityId: view.legalEntityId,
          personId: view.personId,
          establishmentId: known?.establishmentId ?? null,
          workLocationId: known?.workLocationId ?? null,
          from: on,
          to: until,
        }]);
        if (until !== null && !LocalDate.isAfter(until, to)) {
          cursor.set(id, until);
          next.push(id);
        }
      }
    }
    pending = next;
  }
  return out;
}

function placementOn(list: readonly Placement[] | undefined, date: LocalDate): Placement | null {
  if (!list || list.length === 0) return null;
  let found: Placement | null = null;
  for (const item of list) {
    if (item.from <= date && (item.to === null || date < item.to)) found = item;
  }
  return found ?? list[0]!;
}

/** Holidays per Establishment (or Legal Entity) and year, read once each; `stale` past the pack's coverage. */
class HolidayBook {
  private readonly years = new Map<string, { status: 'found'; byDate: Map<LocalDate, string | null>; versions: string[] } | { status: 'stale' }>();

  constructor(private readonly ctx: OperationContext) {}

  async on(place: { establishmentId: Id | null; legalEntityId: Id }, date: LocalDate): Promise<{ holiday: { name: string | null } | null | 'stale'; versions: readonly string[] }> {
    const year = LocalDate.parts(date).year;
    const key = `${place.establishmentId ?? place.legalEntityId}:${year}`;
    if (!this.years.has(key)) {
      try {
        const view = await calendarYear(this.ctx, place.establishmentId ? { establishmentId: place.establishmentId, year } : { legalEntityId: place.legalEntityId, year });
        if (view.status === 'found') {
          const byDate = new Map<LocalDate, string | null>();
          for (const holiday of view.holidays) byDate.set(holiday.date, 'text' in holiday.name ? holiday.name.text : holiday.name.key);
          this.years.set(key, { status: 'found', byDate, versions: view.versions.map(pin => `${pin.pack}@${pin.release}:${pin.key}#${pin.version}`) });
        }
        else {
          this.years.set(key, { status: 'stale' });
        }
      }
      catch {
        this.years.set(key, { status: 'stale' });
      }
    }
    const found = this.years.get(key)!;
    if (found.status === 'stale') return { holiday: 'stale', versions: [] };
    return { holiday: found.byDate.has(date) ? { name: found.byDate.get(date) ?? null } : null, versions: found.versions };
  }
}

/** Zones per (Legal Entity, Establishment, Work Location), read once each. */
class ZoneBook {
  private readonly zones = new Map<string, TimeZone>();

  constructor(private readonly ctx: OperationContext) {}

  async of(place: Placement, on: LocalDate): Promise<TimeZone> {
    const key = `${place.legalEntityId}:${place.establishmentId ?? ''}:${place.workLocationId ?? ''}`;
    if (!this.zones.has(key)) {
      const resolved = await timeZoneFor(this.ctx, { legalEntityId: place.legalEntityId, establishmentId: place.establishmentId, workLocationId: place.workLocationId, on });
      this.zones.set(key, resolved.zone);
    }
    return this.zones.get(key)!;
  }
}

export interface ExpectedLoad {
  readonly days: ReadonlyMap<Id, ReadonlyMap<LocalDate, ExpectedDay>>;
  /** Each relationship's Arrangement on each date (`null` when none), for the results' manifest and the contract view. */
  readonly arrangements: ReadonlyMap<Id, ReadonlyMap<LocalDate, ArrangementFact | null>>;
  /** Each relationship's Legal Entity and Person. */
  readonly anchors: ReadonlyMap<Id, { readonly legalEntityId: Id; readonly personId: Id; readonly establishmentId: Id | null }>;
}

/**
 * Loads the Expected Days of many relationships over a range, in a fixed number of queries per
 * distinct row, schedule, Establishment and year. `override` replaces a relationship's Arrangement
 * (the fact group's preview of a change before it is written).
 */
export async function loadExpectedDays(ctx: OperationContext, input: {
  relationshipIds: readonly Id[];
  from: LocalDate;
  to: LocalDate;
  override?: ReadonlyMap<Id, ArrangementRow>;
  /** Leave time off out (time off's own `workPattern` read). */
  ignoreAbsences?: boolean;
}): Promise<ExpectedLoad> {
  const dates = datesOf(input.from, input.to);
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0) return { days: new Map(), arrangements: new Map(), anchors: new Map() };
  const rows = await arrangementRows(ctx, ids, input.from, input.to);
  for (const [id, row] of input.override ?? []) rows.set(id, [row]);
  const versionIds = [...rows.values()].flat().map(row => row.scheduleVersionId);
  const planned = await registeredPlannedShiftSource()?.planned(ctx, { relationshipIds: ids, from: input.from, to: input.to }) ?? new Map<Id, ReadonlyMap<LocalDate, PlannedShift>>();
  const { schedules, templates } = await catalogueOf(ctx, versionIds);
  for (const byDate of planned.values()) {
    for (const shift of byDate.values()) {
      if (shift.templateVersionId && shift.template) templates.set(shift.templateVersionId, shift.template);
    }
  }
  const crewIds = [...new Set([...rows.values()].flat().map(row => row.crewId).filter((id): id is Id => id !== null))];
  const crews = crewIds.length === 0
    ? new Map<Id, LocalDate>()
    : new Map((await ctx.tx.select({ id: worktimeCrew.id, anchorDate: worktimeCrew.anchorDate }).from(worktimeCrew)
        .where(and(eq(worktimeCrew.organizationId, ctx.organization.id), inArray(worktimeCrew.id, crewIds)))).map(row => [row.id, row.anchorDate]));
  const places = await placements(ctx, ids, input.from, input.to);
  const missing = ids.filter(id => !rows.has(id));
  const traits: ReadonlyMap<Id, { readonly tracksTime: boolean }> = missing.length === 0 ? new Map() : await traitsMany(ctx, { relationshipIds: missing, date: input.from });
  const source = input.ignoreAbsences ? null : registeredAbsenceSource();
  let absences: AbsenceAnswer = { state: 'no_source' };
  if (source) {
    try {
      absences = await source.excused(ctx, { relationshipIds: ids, from: input.from, to: input.to });
    }
    catch {
      absences = { state: 'unavailable' };
    }
  }
  const holidays = new HolidayBook(ctx);
  const zones = new ZoneBook(ctx);

  const days = new Map<Id, Map<LocalDate, ExpectedDay>>();
  const arrangements = new Map<Id, Map<LocalDate, ArrangementFact | null>>();
  const anchors = new Map<Id, { legalEntityId: Id; personId: Id; establishmentId: Id | null }>();
  for (const id of ids) {
    const byDate = new Map<LocalDate, ExpectedDay>();
    const arrangementsByDate = new Map<LocalDate, ArrangementFact | null>();
    for (const date of dates) {
      const place = placementOn(places.get(id), date);
      if (!place) continue;
      if (!anchors.has(id)) anchors.set(id, { legalEntityId: place.legalEntityId, personId: place.personId, establishmentId: place.establishmentId });
      const row = rowOn(rows.get(id), date);
      arrangementsByDate.set(date, row);
      const zone = row?.timeZone ?? await zones.of(place, date);
      const { holiday, versions } = await holidays.on(place, date);
      const schedule = row ? schedules.get(row.scheduleVersionId) : undefined;
      const arrangement: ArrangementView | null | 'not_tracked' = row
        ? { rowId: row.id, scheduleVersionId: row.scheduleVersionId, controlMode: row.controlMode }
        : traits.get(id)?.tracksTime === false ? 'not_tracked' : null;
      byDate.set(date, resolveExpectedDay({
        relationshipId: id,
        date,
        zone,
        arrangement,
        schedule: row && schedule ? { versionId: row.scheduleVersionId, content: schedule } : null,
        templates,
        anchor: row ? (row.crewId ? crews.get(row.crewId) ?? null : row.anchorDate) : null,
        planned: planned.get(id)?.get(date) ?? null,
        holiday,
        calendarVersions: versions,
        absences,
      }));
    }
    days.set(id, byDate);
    arrangements.set(id, arrangementsByDate);
  }
  return { days, arrangements, anchors };
}

/**
 * The Expected Days of many relationships over a range (each relationship's days in date order).
 * A date without an Arrangement is `unknown` (`no_arrangement`), never zero; a relationship the
 * people area does not know is left out.
 */
export const expectedDays = defineQuery('worktime.expectedDays', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<readonly ExpectedDay[]> => {
  const load = await loadExpectedDays(ctx, input);
  return [...load.days.values()].flatMap(byDate => [...byDate.values()]);
});

/** The Expected Day of one relationship on one date (`unknown` when nothing is known). */
export const expectedDay = defineQuery('worktime.expectedDay', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ExpectedDay | null> => {
  const load = await loadExpectedDays(ctx, { relationshipIds: [input.relationshipId], from: input.date, to: input.date });
  return load.days.get(input.relationshipId)?.get(input.date) ?? null;
});

/** One relationship's Arrangement on a date, as the fact group reads it. */
export const arrangement = defineQuery('worktime.arrangement', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ArrangementFact | null> => {
  const rows = await arrangementRows(ctx, [input.relationshipId], input.date, input.date);
  return rowOn(rows.get(input.relationshipId), input.date);
});

/** A day of a work pattern, as time off reads it (its `workPattern`). */
export interface WorkPatternDay {
  readonly date: LocalDate;
  readonly state: ExpectedDay['state'];
  readonly kind: ExpectedDay['kind'];
  readonly contractualSeconds: number;
  readonly holiday: boolean;
}

/**
 * Time off's `workPattern(relationship, interval)`, answered by the Expected Days before absences:
 * what the relationship would have worked on each date, so time off can count an absence in working
 * days or hours. A thin adapter: the absences time off itself supplies are not subtracted.
 */
export const workPattern = defineQuery('worktime.workPattern', async (ctx, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<readonly WorkPatternDay[]> => {
  const load = await loadExpectedDays(ctx, { relationshipIds: [input.relationshipId], from: input.from, to: input.to, ignoreAbsences: true });
  return [...(load.days.get(input.relationshipId)?.values() ?? [])].map(day => ({
    date: day.date,
    state: day.state,
    kind: day.kind,
    contractualSeconds: day.contractualSeconds,
    holiday: day.holiday !== null,
  }));
});
