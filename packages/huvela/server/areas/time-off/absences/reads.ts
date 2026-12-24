/**
 * What the group serves to read absences.
 *
 * - Stable reads other areas bind to, about relationships the caller already decided access for
 *   (they run no access projection and are never served by a route as they are): `awayOn` (whole
 *   days and partial intervals in a range, with the treatment fields time tracking needs) and
 *   `treatmentAt` (the one read for interruption and suspension on a date).
 * - `absenceOverlay`: the people area's overlay (`people.status().away`), viewer-aware: it carries no
 *   reason, and the category only for a viewer of time off when the type shows it.
 * - Lenses for the screens, through the access module: `absences` (the specialist list),
 *   `absence` (one absence with its segments, history and the closed periods it lies in) and
 *   `absencesOfPerson` (the Person Record tab).
 */
import { type SQL, and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { type CatalogLabels, resolveCatalogItem } from '../../../kernel/catalog';
import { GENERIC_PACK } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type LockTouch, locksTouching } from '../../../kernel/periods';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate, type LocalTime, TimeZone } from '../../../kernel/time';
import { absenceTypeCatalog } from '../types/ports';
import { VIEW, absencePopulation, readAbsences } from './access';
import { intervalOf } from './domain/segments';
import { overlayLabel } from './domain/visibility';
import { notFound } from './errors';
import { todayIn } from './kinds';
import { occurrenceRefOf } from './occurrence';
import type { ContractEffect, Counts, Payer, Treatment } from './ports';
import { LIVE_STATES, type SegmentRow, liveSegmentsOf, segmentHistoryOf, segmentsOf } from './rows';
import { type AbsenceOrigin, type AbsenceState, type DayPart, type OccurrenceRef, type QuantityBasis, timeOffAbsence, timeOffAbsenceSegment } from './schema';
import { ABSENCE_TIMELINE, absenceTimeline } from './timelines';

// ---------------------------------------------------------------------------------------------
// awayOn

/** Category-only facts for the analytics population. Never include the absence type or evidence. */
export const absenceSegmentFacts = defineQuery('time-off.absenceSegmentFacts', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }) => {
  const segments = await liveSegmentsOf(ctx, input.relationshipIds);
  return segments.flatMap((segment) => {
    if (segment.startsOn > input.to || (segment.endsOn !== null && segment.endsOn < input.from)) return [];
    return [{ relationship: segment.absence.relationshipId, from: LocalDate.max(input.from, segment.startsOn),
      to: LocalDate.min(input.to, segment.endsOn ?? input.to), category: segment.absence.category,
      day_part: segment.dayPart, starts_at: segment.startTime, ends_at: segment.endTime,
      status: segment.row.status === 'provisional' ? 'provisional' : 'settled',
    }];
  });
});

/** One stretch a relationship is away inside the range asked, from a believed segment. */
export interface AwayStretch {
  readonly relationshipId: Id;
  readonly absenceId: Id;
  readonly segmentId: Id;
  /** Clipped to the range asked. */
  readonly from: LocalDate;
  /** Last day, inclusive, clipped to the range asked. */
  readonly to: LocalDate;
  readonly coverage: 'full_day' | 'partial';
  readonly dayPart: DayPart;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
  /** The treatment may still change (a benefit pending). */
  readonly provisional: boolean;
  readonly payer: Payer;
  /** Whether the time counts as service (time tracking: as worked). */
  readonly serviceTimeCounts: Counts;
  readonly contractEffect: ContractEffect;
  readonly reasonClass: 'absence' | 'unjustified' | 'bank_compensation';
}

/**
 * The stretches each relationship is away between `from` and `to` (inclusive): whole days and
 * partial intervals of the absences in force, each with its absence, whether its treatment is
 * provisional and the treatment fields time tracking and payroll need. For areas that already
 * decided access for the relationship.
 */
export const awayOn = defineQuery('time-off.awayOn', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<readonly AwayStretch[]> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const segments = await liveSegmentsOf(ctx, input.relationshipIds);
  const out: AwayStretch[] = [];
  for (const segment of segments) {
    if (segment.startsOn > to || (segment.endsOn !== null && segment.endsOn < from)) continue;
    const treatment = segment.row.treatment;
    out.push({
      relationshipId: segment.absence.relationshipId,
      absenceId: segment.absenceId,
      segmentId: segment.id,
      from: LocalDate.max(segment.startsOn, from),
      to: segment.endsOn === null ? to : LocalDate.min(segment.endsOn, to),
      coverage: segment.dayPart === 'full' ? 'full_day' : 'partial',
      dayPart: segment.dayPart,
      startTime: segment.startTime,
      endTime: segment.endTime,
      provisional: segment.row.status === 'provisional',
      payer: treatment.payer,
      serviceTimeCounts: treatment.serviceTimeCounts,
      contractEffect: treatment.contractEffect,
      reasonClass: segment.absence.category === 'unjustified' ? 'unjustified' : segment.absence.category === 'compensatory' ? 'bank_compensation' : 'absence',
    });
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// treatmentAt

/** The contract effect of a relationship on a date: `none` means no absence, not that work happened. */
export interface TreatmentReading {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  /** `unknown` before the Absence Timeline knows the relationship. */
  readonly state: 'known' | 'unknown';
  readonly contractEffect: ContractEffect;
  readonly payer: Payer | null;
  readonly serviceTimeCounts: Counts | null;
  readonly countsForVacationAcquisition: Counts | null;
  readonly countsForAnnualBonus: Counts | null;
  readonly depositsDue: Counts | null;
  readonly status: Treatment['status'] | null;
  readonly segmentId: Id | null;
  /** The pack, its release and the datasets the treatment was pinned with; and the Timeline row read, for a pin. */
  readonly provenance: { readonly pack: string; readonly release: string; readonly basisKey: string; readonly timelineRowId: Id | null } | null;
}

/** The pinned treatment in force for a relationship on a date, read from the Absence Timeline. */
export const treatmentAt = defineQuery('time-off.treatmentAt', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<TreatmentReading> => {
  const date = LocalDate.parse(input.date);
  const empty = { payer: null, serviceTimeCounts: null, countsForVacationAcquisition: null, countsForAnnualBonus: null, depositsDue: null, status: null, segmentId: null } as const;
  const reading = await absenceTimeline.at(ctx, { subjectId: input.relationshipId, date });
  if (reading.state === 'unknown') return { relationshipId: input.relationshipId, date, state: 'unknown', contractEffect: 'none', ...empty, provenance: null };
  const segmentId = reading.value.segmentId;
  if (reading.value.state === 'present' || !segmentId) {
    return { relationshipId: input.relationshipId, date, state: 'known', contractEffect: 'none', ...empty, provenance: { pack: '', release: '', basisKey: '', timelineRowId: reading.id } };
  }
  const [segment] = await ctx.tx.select().from(timeOffAbsenceSegment)
    .where(and(eq(timeOffAbsenceSegment.organizationId, ctx.organization.id), eq(timeOffAbsenceSegment.id, segmentId)));
  if (!segment) throw notFound('absence');
  const treatment = segment.treatment;
  return {
    relationshipId: input.relationshipId,
    date,
    state: 'known',
    contractEffect: treatment.contractEffect,
    payer: treatment.payer,
    serviceTimeCounts: treatment.serviceTimeCounts,
    countsForVacationAcquisition: treatment.countsForVacationAcquisition,
    countsForAnnualBonus: treatment.countsForAnnualBonus,
    depositsDue: treatment.depositsDue,
    status: treatment.status,
    segmentId,
    provenance: { pack: treatment.pack, release: treatment.release, basisKey: treatment.basisKey, timelineRowId: reading.id },
  };
});

// ---------------------------------------------------------------------------------------------
// The absence overlay of the people area

/** An absence of a relationship on a date, as the people area's overlay supplies it. */
export interface AbsenceRefView {
  readonly id: Id;
  readonly from: LocalDate;
  /** The last day, or the expected one; `null` when nobody knows. */
  readonly to: LocalDate | null;
  readonly toIsEstimate: boolean;
  readonly coverage: 'full_day' | 'partial';
  /** The category, only when the viewer reads time off about the person and the type shows it; otherwise `null`. */
  readonly label: string | null;
}

/**
 * The absences among `ids` the viewer reads time off about: the Host Permission and a rule of the
 * access population (a Grant, the self rule, the reporting line). An existence check: nothing is
 * written to the access log, since the overlay is read wherever a person is shown.
 */
async function readableAbsences(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (ids.length === 0 || !ctx.can(VIEW)) return new Set();
  const where = await absencePopulation(ctx, VIEW);
  const rows = await ctx.tx.select({ id: timeOffAbsence.id }).from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, [...ids]), where));
  return new Set(rows.map(row => row.id));
}

/** Who is away on a date, per relationship asked, decided per viewer. */
export async function absencesOnDate(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate }): Promise<ReadonlyMap<Id, AbsenceRefView>> {
  const out = new Map<Id, AbsenceRefView>();
  if (input.relationshipIds.length === 0) return out;
  const segments = (await liveSegmentsOf(ctx, input.relationshipIds))
    .filter(segment => segment.startsOn <= input.date && (segment.endsOn === null || input.date <= segment.endsOn));
  const readable = await readableAbsences(ctx, [...new Set(segments.map(segment => segment.absence.id))]);
  for (const segment of segments) {
    const record = segment.absence;
    const coverage = segment.dayPart === 'full' ? 'full_day' : 'partial';
    const existing = out.get(record.relationshipId);
    if (existing && existing.coverage === 'full_day') continue;
    const to = record.endsOn ?? record.expectedEnd;
    out.set(record.relationshipId, {
      id: record.id,
      from: record.startsOn,
      to,
      toIsEstimate: record.endsOn === null || record.expectedEndEstimated,
      coverage,
      label: overlayLabel({ readsTimeOff: readable.has(record.id) }, record.shownCategory),
    });
  }
  return out;
}

/** The overlay the people area reads `away` from; the composition registers it. */
export const absenceOverlay = { id: 'time-off.absences', away: absencesOnDate } as const;

// ---------------------------------------------------------------------------------------------
// Lenses for the screens

/** The type of an absence as a screen names it: a pack type by its copy key, an Organization type by its labels. */
export interface TypeName {
  readonly code: string;
  readonly labelKey: string | null;
  readonly labels: CatalogLabels;
}

async function typeNamer(ctx: OperationContext) {
  const cache = new Map<string, TypeName>();
  return async (code: string | null | undefined, source: 'pack' | 'organization', pack: string | null, legalEntityId: Id, on: LocalDate): Promise<TypeName | null> => {
    if (!code) return null;
    const key = `${source}:${code}`;
    const cached = cache.get(key);
    if (cached) return cached;
    let name: TypeName;
    if (source === 'pack') {
      const local = pack && code.startsWith(`${pack}.`) ? code.slice(pack.length + 1) : code;
      name = { code, labelKey: `huvela.pack.${pack ?? GENERIC_PACK}.time_off.types.${local}`, labels: {} };
    }
    else {
      let labels: CatalogLabels = {};
      try {
        labels = (await resolveCatalogItem(ctx, { kind: absenceTypeCatalog.key, code, on, legalEntityId })).labels;
      }
      catch (error) {
        if (!(error instanceof HuvelaError)) throw error;
      }
      name = { code, labelKey: null, labels };
    }
    cache.set(key, name);
    return name;
  };
}

const LIST_COLUMNS = {
  id: timeOffAbsence.id,
  personId: timeOffAbsence.personId,
  relationshipId: timeOffAbsence.relationshipId,
  legalEntityId: timeOffAbsence.legalEntityId,
  typeCode: timeOffAbsence.typeCode,
  typeSource: timeOffAbsence.typeSource,
  typePack: timeOffAbsence.typePack,
  category: timeOffAbsence.category,
  shownTypeCode: timeOffAbsence.shownTypeCode,
  shownCategory: timeOffAbsence.shownCategory,
  unit: timeOffAbsence.unit,
  state: timeOffAbsence.state,
  origin: timeOffAbsence.origin,
  startsOn: timeOffAbsence.startsOn,
  endsOn: timeOffAbsence.endsOn,
  dayPart: timeOffAbsence.dayPart,
  startTime: timeOffAbsence.startTime,
  endTime: timeOffAbsence.endTime,
  expectedEnd: timeOffAbsence.expectedEnd,
  expectedEndEstimated: timeOffAbsence.expectedEndEstimated,
  actualReturnOn: timeOffAbsence.actualReturnOn,
  interruptedOn: timeOffAbsence.interruptedOn,
  evidenceOnly: timeOffAbsence.evidenceOnly,
  version: timeOffAbsence.version,
};

interface RawRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** One absence in a list, as the viewer may see it. */
export interface AbsenceRow {
  readonly id: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  /** The type, when the viewer reads `health_occupational`; else `null` (see `shownType`). */
  readonly type: TypeName | null;
  readonly category: string | null;
  /** The type and category the type lets a `time` reader see; `null` for "dates only". */
  readonly shownType: TypeName | null;
  readonly shownCategory: string | null;
  readonly state: AbsenceState;
  readonly origin: AbsenceOrigin;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly dayPart: DayPart;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
  readonly expectedEnd: LocalDate | null;
  readonly expectedEndEstimated: boolean;
  readonly actualReturnOn: LocalDate | null;
  readonly interruptedOn: LocalDate | null;
  readonly evidenceOnly: boolean;
  /** In progress on today's date in the Legal Entity's zone. */
  readonly inProgress: boolean;
  readonly version: number;
}

async function rowsToView(ctx: OperationContext, rows: readonly RawRow[]): Promise<AbsenceRow[]> {
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.map(row => row.personId as Id))], purpose: 'everyday' });
  const namer = await typeNamer(ctx);
  const todays = new Map<Id, LocalDate>();
  const out: AbsenceRow[] = [];
  for (const row of rows) {
    const legalEntityId = row.legalEntityId as Id;
    if (!todays.has(legalEntityId)) todays.set(legalEntityId, todayIn(ctx, (await getLegalEntity(ctx, { id: legalEntityId })).timeZone));
    const today = todays.get(legalEntityId)!;
    const startsOn = row.startsOn as LocalDate;
    const endsOn = (row.endsOn ?? null) as LocalDate | null;
    const source = row.typeSource as 'pack' | 'organization';
    const pack = (row.typePack ?? null) as string | null;
    out.push({
      id: row.id,
      personId: row.personId as Id,
      personName: names.get(row.personId as Id) ?? null,
      relationshipId: row.relationshipId as Id,
      legalEntityId,
      type: await namer(row.typeCode as string | undefined, source, pack, legalEntityId, startsOn),
      category: (row.category ?? null) as string | null,
      shownType: await namer(row.shownTypeCode as string | null | undefined, source, pack, legalEntityId, startsOn),
      shownCategory: (row.shownCategory ?? null) as string | null,
      state: row.state as AbsenceState,
      origin: row.origin as AbsenceOrigin,
      startsOn,
      endsOn,
      dayPart: row.dayPart as DayPart,
      startTime: (row.startTime ?? null) as LocalTime | null,
      endTime: (row.endTime ?? null) as LocalTime | null,
      expectedEnd: (row.expectedEnd ?? null) as LocalDate | null,
      expectedEndEstimated: Boolean(row.expectedEndEstimated),
      actualReturnOn: (row.actualReturnOn ?? null) as LocalDate | null,
      interruptedOn: (row.interruptedOn ?? null) as LocalDate | null,
      evidenceOnly: Boolean(row.evidenceOnly),
      inProgress: (LIVE_STATES as readonly string[]).includes(row.state as string) && startsOn <= today && (endsOn === null || today <= endsOn),
      version: row.version as number,
    });
  }
  return out;
}

export interface AbsenceFilters {
  readonly legalEntityId?: Id | null;
  readonly personId?: Id | null;
  /** `live` (reported or confirmed, the default), `reported`, `cancelled` or `all`. */
  readonly state?: 'live' | 'reported' | 'cancelled' | 'all' | null;
  /** Absences that meet `[from, to]`. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  /** Only those in progress today, or starting from today. */
  readonly when?: 'current' | 'upcoming' | 'past' | null;
  readonly limit?: number | null;
}

export interface AbsenceListView {
  readonly items: readonly AbsenceRow[];
  /** More rows matched than `limit`. */
  readonly truncated: boolean;
}

/** Every absence the viewer may see, newest start first, filtered. */
export const absences = defineQuery('time-off.absences', async (ctx, input: AbsenceFilters): Promise<AbsenceListView> => {
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 500);
  const today = todayIn(ctx, await todayZone(ctx, input.legalEntityId ?? null));
  const conditions: SQL[] = [eq(timeOffAbsence.organizationId, ctx.organization.id)];
  if (input.legalEntityId) conditions.push(eq(timeOffAbsence.legalEntityId, input.legalEntityId));
  if (input.personId) conditions.push(eq(timeOffAbsence.personId, input.personId));
  const state = input.state ?? 'live';
  if (state === 'live') conditions.push(inArray(timeOffAbsence.state, [...LIVE_STATES]));
  else if (state === 'reported') conditions.push(eq(timeOffAbsence.state, 'reported'));
  else if (state === 'cancelled') conditions.push(inArray(timeOffAbsence.state, ['cancelled', 'dismissed']));
  if (input.from) conditions.push(or(isNull(timeOffAbsence.endsOn), gte(timeOffAbsence.endsOn, LocalDate.parse(input.from)))!);
  if (input.to) conditions.push(lte(timeOffAbsence.startsOn, LocalDate.parse(input.to)));
  if (input.when === 'current') conditions.push(lte(timeOffAbsence.startsOn, today), or(isNull(timeOffAbsence.endsOn), gte(timeOffAbsence.endsOn, today))!);
  if (input.when === 'upcoming') conditions.push(gte(timeOffAbsence.startsOn, today));
  if (input.when === 'past') conditions.push(lte(timeOffAbsence.endsOn, today));
  const rows = await readAbsences<RawRow>(ctx, {
    capability: VIEW,
    tables: timeOffAbsence,
    describe: input.personId ? { personId: input.personId } : { list: 'time_off_absences' },
    query: ({ where, select }) => ctx.tx.select({ ...LIST_COLUMNS, ...select }).from(timeOffAbsence)
      .where(and(...conditions, where))
      .orderBy(desc(timeOffAbsence.startsOn), asc(timeOffAbsence.id))
      .limit(limit + 1) as unknown as Promise<RawRow[]>,
  }) as unknown as RawRow[];
  const items = await rowsToView(ctx, rows.slice(0, limit));
  return { items, truncated: rows.length > limit };
});

/** The zone "today" is read in for a list: the Legal Entity's, or UTC across entities. */
async function todayZone(ctx: OperationContext, legalEntityId: Id | null): Promise<TimeZone> {
  if (!legalEntityId) return TimeZone.utc;
  return (await getLegalEntity(ctx, { id: legalEntityId })).timeZone;
}

/** The Person Record's time-off tab: the Person's absences the viewer may see, current and upcoming first, then the past. */
export const absencesOfPerson = defineQuery('time-off.absencesOfPerson', async (ctx, input: { personId: Id }): Promise<AbsenceListView> => {
  return absences(ctx, { personId: input.personId, state: 'all', limit: 200 });
});

/** One segment as the detail shows it; the treatment only for a reader of `health_occupational`. */
export interface SegmentView {
  readonly id: Id;
  readonly sequence: number;
  readonly kind: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly dayPart: DayPart;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
  readonly quantity: string | null;
  readonly unit: string;
  readonly basis: QuantityBasis;
  readonly status: 'provisional' | 'final';
  readonly treatment: Treatment | null;
  /** History only: superseded by a later row, or a removal. */
  readonly supersedes: Id | null;
  readonly removed: boolean;
  readonly recordedAt: Instant;
  readonly reason: string | null;
}

export interface AbsenceDetail extends AbsenceRow {
  readonly note: string | null;
  readonly cancelReason: string | null;
  readonly interruptionCause: string | null;
  /**
   * The Safety Occurrence or Accident Report the absence follows, as recorded and never resolved;
   * `null` without one or for a reader without `health_occupational`.
   */
  readonly occurrenceRef: OccurrenceRef | null;
  /** The day an occupational nexus was recognised; `null` otherwise, or for a reader without the class. */
  readonly nexusRecognisedOn: LocalDate | null;
  readonly segments: readonly SegmentView[];
  /** Every segment row ever recorded, oldest first. */
  readonly history: readonly SegmentView[];
  /** The closed periods of every owner the absence lies in. */
  readonly locks: readonly LockTouch[];
  /** The serving pack's note about statutory answers, for "records only". */
  readonly recordsOnly: boolean;
  /** The actions the viewer may take now. */
  readonly can: { readonly change: boolean; readonly correct: boolean; readonly cancel: boolean };
}

const segmentView = (row: SegmentRow, clinical: boolean): SegmentView => ({
  id: row.id,
  sequence: row.sequence,
  kind: clinical ? row.kind : 'main',
  startsOn: row.startsOn,
  endsOn: row.endsOn,
  dayPart: row.dayPart,
  startTime: row.startTime,
  endTime: row.endTime,
  quantity: row.quantity,
  unit: row.unit,
  basis: row.quantityBasis,
  status: row.status,
  treatment: clinical ? row.treatment : null,
  supersedes: row.supersedes,
  removed: row.removed,
  recordedAt: row.recordedAt,
  reason: clinical ? row.reason : null,
});

/** One absence with its segments, its segment history and the closed periods it lies in. */
export const absence = defineQuery('time-off.absence', async (ctx, input: { absenceId: Id }): Promise<AbsenceDetail> => {
  const rows = await readAbsences<RawRow>(ctx, {
    capability: VIEW,
    tables: timeOffAbsence,
    query: ({ where, select }) => ctx.tx.select({
      ...LIST_COLUMNS,
      note: timeOffAbsence.note,
      cancelReason: timeOffAbsence.cancelReason,
      interruptionCause: timeOffAbsence.interruptionCause,
      occurrenceRefKind: timeOffAbsence.occurrenceRefKind,
      occurrenceRefId: timeOffAbsence.occurrenceRefId,
      nexusRecognisedOn: timeOffAbsence.nexusRecognisedOn,
      ...select,
    }).from(timeOffAbsence)
      .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, input.absenceId), where)) as unknown as Promise<RawRow[]>,
  }) as unknown as (RawRow & { accessHidden: readonly string[] })[];
  const raw = rows[0];
  if (!raw) throw notFound('absence');
  const [view] = await rowsToView(ctx, [raw]);
  if (!view) throw notFound('absence');
  // The segments' kind, treatment and reasons say as much as the type: shown only with the type.
  const clinical = !raw.accessHidden.includes('typeCode');
  const current = await segmentsOf(ctx, [view.id]);
  const history = await segmentHistoryOf(ctx, view.id);
  const locks = await locksTouching(ctx, { timeline: ABSENCE_TIMELINE, subjectId: view.relationshipId, interval: intervalOf(view) });
  const entity = await getLegalEntity(ctx, { id: view.legalEntityId });
  const manages = ctx.can('huvela.time_off.manage');
  const live = (LIVE_STATES as readonly string[]).includes(view.state);
  return {
    ...view,
    note: (raw.note ?? null) as string | null,
    cancelReason: (raw.cancelReason ?? null) as string | null,
    interruptionCause: (raw.interruptionCause ?? null) as string | null,
    occurrenceRef: occurrenceRefOf({
      occurrenceRefKind: (raw.occurrenceRefKind ?? null) as OccurrenceRef['kind'] | null,
      occurrenceRefId: (raw.occurrenceRefId ?? null) as Id | null,
    }),
    nexusRecognisedOn: (raw.nexusRecognisedOn ?? null) as LocalDate | null,
    segments: current.map(row => segmentView(row, clinical)),
    history: history.map(row => segmentView(row, clinical)),
    locks,
    recordsOnly: entity.pack === GENERIC_PACK,
    can: { change: manages && live, correct: manages && live, cancel: manages && live },
  };
});

/** Minimal administrative facts for the Safety outbox reaction; never exposes notes or clinical data. */
export async function absenceAccidentFacts(ctx: OperationContext, input: { absenceId: Id }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) return null;
  const t = timeOffAbsence;
  const [row] = await ctx.tx.select({ relationshipId: t.relationshipId, legalEntityId: t.legalEntityId, category: t.category, state: t.state, occurrenceRefKind: t.occurrenceRefKind, occurrenceRefId: t.occurrenceRefId, nexusRecognisedOn: t.nexusRecognisedOn }).from(t)
    .where(and(eq(t.organizationId, ctx.organization.id), eq(t.id, input.absenceId)));
  if (!row) return null;
  return { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, accident: row.category === 'work_accident' && row.state !== 'cancelled', recognised: row.nexusRecognisedOn !== null, occurrenceRef: occurrenceRefOf(row) };
}
