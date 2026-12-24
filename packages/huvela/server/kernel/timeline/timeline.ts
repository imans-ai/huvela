/**
 * Timelines (ADR 0006): a declaration over an owner's Timeline table, and the operations an area
 * calls on it. The kernel is the only writer of the table. Hidden here: half-open intervals,
 * closing rows by superseding and restating them, serialising writers per subject, the trigger
 * check, the "as known at" predicate, the origin rules and telling Period Locks what changed.
 */
import { type SQL, and, asc, eq, getTableColumns, gt, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { type AuditSubject, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, type SubjectKind, newId } from '../ids';
import { type Instant, LocalDate, TimeZone, today } from '../time';
import { type AnyTimelineTable, type RowKind, type TimelineKey, TIMELINE_KEYS, isTimelineTable } from './columns';
import type { Interval } from './domain/intervals';
import { type CurrentRow, type WritePlan, planCancellation, planChange, planCorrection } from './domain/plan';

// ---------------------------------------------------------------------------------------------
// Public shapes

/** Where a row came from: the Movement that decided it or the Import Run that loaded it. */
export type Origin = { readonly movementId: Id; readonly importRunId?: never } | { readonly importRunId: Id; readonly movementId?: never };

/** One row of a Timeline as callers see it: the value, its interval and how it was recorded. */
export interface TimelineEntry<V> {
  readonly id: Id;
  readonly from: LocalDate;
  /** First day the value no longer holds; `null` when it has no end. */
  readonly to: LocalDate | null;
  readonly value: V;
  readonly kind: RowKind;
  readonly reason: string | null;
  readonly origin: Origin | null;
  readonly recordedAt: Instant;
  readonly recordedBy: string;
}

/** A row no longer believed, with when it stopped being believed and the row that replaced it. */
export interface SupersededEntry<V> extends TimelineEntry<V> {
  readonly supersededAt: Instant;
  readonly supersededBy: Id | null;
}

/** The value on a date: known, with the row that holds it. */
export interface KnownReading<V> extends TimelineEntry<V> {
  readonly state: 'known';
  readonly timeline: string;
  readonly subjectId: Id;
}

/**
 * Nothing is recorded for the date: it is before the subject's first row, or the subject has no
 * row. `knownFrom` is where the Timeline starts, or `null` when it has no row. Never a guess.
 */
export interface UnknownReading {
  readonly state: 'unknown';
  readonly timeline: string;
  readonly subjectId: Id;
  readonly knownFrom: LocalDate | null;
}

export type TimelineReading<V> = KnownReading<V> | UnknownReading;

export interface TimelineHistory<V> {
  readonly timeline: string;
  readonly subjectId: Id;
  /** First day anything is known; `null` when nothing is. */
  readonly knownFrom: LocalDate | null;
  /** The rows believed (now, or as known at the instant asked), by date. */
  readonly rows: readonly TimelineEntry<V>[];
  /** Rows no longer believed, oldest recording first; empty unless asked for. */
  readonly superseded: readonly SupersededEntry<V>[];
}

export interface ChangeInput<I> {
  readonly subjectId: Id;
  /** The day the new value takes effect; it may be in the future. */
  readonly from: LocalDate;
  readonly value: I;
  readonly reason?: string;
  readonly origin?: Origin;
}

export interface CorrectionInput<I> {
  readonly subjectId: Id;
  /** First day of what was recorded wrongly. */
  readonly from: LocalDate;
  /** First day after it; by default the end of the row `from` falls in. */
  readonly to?: LocalDate | null;
  readonly value: I;
  /** Why the recorded value was wrong. Required. */
  readonly reason: string;
  readonly origin?: Origin;
}

export interface CancellationInput {
  readonly subjectId: Id;
  /** The day the cancelled Change was to take effect. */
  readonly from: LocalDate;
  readonly reason: string;
}

export interface ReadInput {
  readonly date: LocalDate;
  /** Read what was believed at this instant instead of now. */
  readonly asKnownAt?: Instant;
}

/** Audit anchors of a subject, so its events are found by Person and relationship. */
export type SubjectAnchors = Pick<AuditSubject, 'legalEntityId' | 'personId' | 'employmentRelationshipId'>;

export interface TimelineDeclaration<T extends AnyTimelineTable> {
  /** `<module>.<fact group>`, such as `people.assignment`. Names its audit actions and its pins. */
  readonly name: string;
  /** The owner's table, built with `timelineTable`. */
  readonly table: T;
  /** The registered subject kind of the subjects (an audit event is about the subject). */
  readonly subject: SubjectKind;
  /** Every row must carry an origin (a Movement or an Import Run). */
  readonly originRequired?: boolean;
  /** The audit anchors of a subject, when it has them. */
  readonly anchors?: (ctx: OperationContext, subjectId: Id) => SubjectAnchors | Promise<SubjectAnchors>;
}

/** The values of a Timeline row as read: the owner's columns. */
export type TimelineValue<T extends AnyTimelineTable> = Omit<T['$inferSelect'], TimelineKey>;
/** The values of a Timeline row as written: the owner's columns. */
export type TimelineValueInput<T extends AnyTimelineTable> = Omit<T['$inferInsert'], TimelineKey>;

/** A declared Timeline: the operations an area calls. */
export interface Timeline<V, I = V> {
  readonly name: string;
  /** Records a Change: the value holds from `from` until the next Change. */
  change(ctx: Context, input: ChangeInput<I>): Promise<TimelineEntry<V>>;
  /** Records a Correction: replaces what was recorded on an interval, keeping the old rows. */
  correct(ctx: Context, input: CorrectionInput<I>): Promise<TimelineEntry<V>>;
  /** Cancels a Change that has not taken effect yet. */
  cancelFuture(ctx: Context, input: CancellationInput): Promise<void>;
  /** The value on a date for one subject, or `unknown`. */
  at(ctx: Context, input: ReadInput & { readonly subjectId: Id }): Promise<TimelineReading<V>>;
  /** The value on a date for many subjects: one reading per subject asked, `unknown` included. */
  atMany(ctx: Context, input: ReadInput & { readonly subjectIds: readonly Id[] }): Promise<ReadonlyMap<Id, TimelineReading<V>>>;
  /** The rows of one subject, where it starts and, if asked, what was superseded. */
  history(ctx: Context, input: { readonly subjectId: Id; readonly asKnownAt?: Instant; readonly includeSuperseded?: boolean }): Promise<TimelineHistory<V>>;
}

/** What a write changed, for the modules that must hear about it in the same transaction. */
export interface TimelineWrite {
  readonly timeline: string;
  readonly subjectId: Id;
  readonly kind: 'change' | 'correction' | 'cancellation';
  /** The dates whose value is now different. */
  readonly touched: Interval;
  /** The row that carries the written value; none for a cancellation. */
  readonly written: Id | null;
  readonly superseded: readonly Id[];
}

export type TimelineWriteObserver = (ctx: CommandContext, write: TimelineWrite) => Promise<void>;

/**
 * A reading a Period Lock used: the timeline, the subject and the row it pins, or `null` when the
 * reading was `unknown` (nothing was recorded for the subject): a row recorded later inside the
 * locked interval, such as a hire confirmed with a past start, is then an impact too.
 */
export interface Pin {
  readonly timeline: string;
  readonly subjectId: Id;
  readonly rowId: Id | null;
}

// ---------------------------------------------------------------------------------------------
// Declarations

interface Declared {
  readonly name: string;
  readonly table: AnyTimelineTable;
  /** `huvela.people_assignment`. */
  readonly qualifiedName: string;
  /** `"huvela"."people_assignment"`, for a `regclass`. */
  readonly regclass: string;
  readonly valueKeys: readonly string[];
  readonly subject: SubjectKind;
  readonly originRequired: boolean;
  readonly anchors?: TimelineDeclaration<AnyTimelineTable>['anchors'];
}

const NAME = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const declared = new Map<string, Declared>();
const guarded = new WeakSet<object>();
const observers = new Map<string, TimelineWriteObserver>();

/**
 * "Today" for cancelling a future Change: the date in the time zone that reaches a day first, so a
 * row counts as future only while its day has started nowhere. The kernel does not know a
 * subject's zone; an owner that does may refuse earlier.
 */
const EARLIEST_ZONE = TimeZone.parse('Pacific/Kiritimati');

/**
 * Declares a Timeline over an owner's table and returns its operations.
 *
 * ```ts
 * export const assignment = defineTimeline({
 *   name: 'people.assignment', table: peopleAssignment, subject: relationshipKind, originRequired: true,
 * });
 * await assignment.change(ctx, { subjectId, from, value: { unitId, jobId }, origin: { movementId } });
 * const reading = await assignment.at(ctx, { subjectId, date });
 * if (reading.state === 'unknown') ...
 * ```
 */
export function defineTimeline<T extends AnyTimelineTable>(declaration: TimelineDeclaration<T>): Timeline<TimelineValue<T>, TimelineValueInput<T>> {
  const { name, table } = declaration;
  if (!NAME.test(name)) throw new TypeError(`A Timeline is named <module>.<fact group>, not "${name}"`);
  if (!isTimelineTable(table)) throw new TypeError(`Timeline ${name} needs a table built with timelineTable`);
  if (declared.has(name)) throw new TypeError(`Timeline ${name} is declared twice`);
  const config = getTableConfig(table);
  const entry: Declared = {
    name,
    table,
    qualifiedName: `${config.schema ?? 'public'}.${config.name}`,
    regclass: `"${config.schema ?? 'public'}"."${config.name}"`,
    valueKeys: Object.keys(getTableColumns(table)).filter(key => !(TIMELINE_KEYS as readonly string[]).includes(key)),
    subject: declaration.subject,
    originRequired: declaration.originRequired ?? false,
    anchors: declaration.anchors as Declared['anchors'],
  };
  declared.set(name, entry);
  type V = TimelineValue<T>;
  return Object.freeze({
    name,
    change: (ctx, input) => changeCommand(ctx, { timeline: entry, input }) as Promise<TimelineEntry<V>>,
    correct: (ctx, input) => correctCommand(ctx, { timeline: entry, input }) as Promise<TimelineEntry<V>>,
    cancelFuture: (ctx, input) => cancelCommand(ctx, { timeline: entry, input }),
    at: async (ctx, input) => (await readQuery(ctx, { timeline: entry, subjectIds: [input.subjectId], date: input.date, asKnownAt: input.asKnownAt })).get(input.subjectId) as TimelineReading<V>,
    atMany: (ctx, input) => readQuery(ctx, { timeline: entry, subjectIds: input.subjectIds, date: input.date, asKnownAt: input.asKnownAt }) as Promise<ReadonlyMap<Id, TimelineReading<V>>>,
    history: (ctx, input) => historyQuery(ctx, { timeline: entry, ...input }) as Promise<TimelineHistory<V>>,
  } satisfies Timeline<V, TimelineValueInput<T>>);
}

/**
 * Lets a kernel module hear about every Timeline write inside the writer's transaction (the
 * `periods` module records Period Impacts this way). Registering a name again replaces it.
 */
export function observeTimelineWrites(name: string, observer: TimelineWriteObserver): () => void {
  observers.set(name, observer);
  return () => {
    if (observers.get(name) === observer) observers.delete(name);
  };
}

// ---------------------------------------------------------------------------------------------
// Rows

type StoredRow = {
  readonly id: Id;
  readonly subjectId: Id;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly recordedAt: Instant;
  readonly recordedBy: string;
  readonly kind: RowKind;
  readonly reason: string | null;
  readonly supersededAt: Instant | null;
  readonly supersededBy: Id | null;
  readonly movementId: Id | null;
  readonly importRunId: Id | null;
} & Readonly<Record<string, unknown>>;

function originOf(row: StoredRow): Origin | null {
  if (row.movementId) return { movementId: row.movementId };
  if (row.importRunId) return { importRunId: row.importRunId };
  return null;
}

function valueOf(timeline: Declared, row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(timeline.valueKeys.filter(key => key in row).map(key => [key, row[key]]));
}

function entryOf(timeline: Declared, row: StoredRow): TimelineEntry<unknown> {
  return {
    id: row.id,
    from: row.validFrom,
    to: row.validTo,
    value: valueOf(timeline, row),
    kind: row.kind,
    reason: row.reason,
    origin: originOf(row),
    recordedAt: row.recordedAt,
    recordedBy: row.recordedBy,
  };
}

/** Rows believed now, or at `asKnownAt`. */
function believed(table: AnyTimelineTable, asKnownAt: Instant | undefined): SQL {
  if (asKnownAt === undefined) return isNull(table.supersededAt);
  return and(lte(table.recordedAt, asKnownAt), or(isNull(table.supersededAt), gt(table.supersededAt, asKnownAt)))!;
}

const ofOrganization = (ctx: OperationContext, table: AnyTimelineTable) => eq(table.organizationId, ctx.organization.id);

// ---------------------------------------------------------------------------------------------
// Writing

function invalid(i18nKey: string, message: string): HuvelaError {
  return new HuvelaError('invalid_input', { i18nKey, message });
}

function checkOrigin(timeline: Declared, origin: Origin | undefined): { movementId: Id | null; importRunId: Id | null } {
  const movementId = origin?.movementId ?? null;
  const importRunId = origin?.importRunId ?? null;
  if (movementId !== null && importRunId !== null) {
    throw invalid('huvela.timeline.errors.two_origins', 'A Timeline row comes from a Movement or from an Import Run, not both');
  }
  if (timeline.originRequired && movementId === null && importRunId === null) {
    throw invalid('huvela.timeline.errors.origin_required', `Every row of ${timeline.name} names its Movement or Import Run`);
  }
  return { movementId, importRunId };
}

function checkValue(timeline: Declared, value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw invalid('huvela.timeline.errors.value_required', `A row of ${timeline.name} has a value`);
  const unknown = Object.keys(value).filter(key => !timeline.valueKeys.includes(key));
  if (unknown.length > 0) {
    throw new HuvelaError('invalid_input', { message: `${timeline.name} has no column ${unknown.join(', ')}`, details: { columns: unknown } });
  }
  return valueOf(timeline, value as Record<string, unknown>);
}

function checkReason(reason: string | undefined, required: boolean): string | null {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text === '') {
    if (required) throw invalid('huvela.timeline.errors.reason_required', 'A Correction or a cancellation states its reason');
    return null;
  }
  if (text.length > 2000) throw new HuvelaError('invalid_input', { message: 'A reason has at most 2000 characters' });
  return text;
}

function recorder(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

/** The migration installed the overlap re-check on this table (checked once per table). */
async function assertGuarded(ctx: OperationContext, timeline: Declared): Promise<void> {
  if (guarded.has(timeline.table)) return;
  const result = await ctx.tx.execute(sql`
    select 1 from pg_trigger
    where tgrelid = ${timeline.regclass}::regclass and tgname = 'huvela_timeline_guard'
  `);
  const rows = Array.isArray(result) ? result : (result as { rows: unknown[] }).rows;
  if (rows.length === 0) {
    throw new TypeError(`Table ${timeline.qualifiedName} of Timeline ${timeline.name} has no overlap re-check: its migration must call "huvela"."make_timeline"`);
  }
  guarded.add(timeline.table);
}

/**
 * Serialises writers of one subject of one Timeline until the transaction ends. The trigger takes
 * the same lock, so a direct insert waits for the kernel and the other way round.
 */
async function lockSubject(ctx: OperationContext, timeline: Declared, subjectId: Id): Promise<void> {
  const key = `huvela.timeline:${timeline.qualifiedName}:${ctx.organization.id}:${subjectId}`;
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

async function currentRows(ctx: OperationContext, timeline: Declared, subjectId: Id): Promise<StoredRow[]> {
  const { table } = timeline;
  const rows = await ctx.tx.select().from(table)
    .where(and(ofOrganization(ctx, table), eq(table.subjectId, subjectId), isNull(table.supersededAt)))
    .orderBy(asc(table.validFrom));
  return rows as unknown as StoredRow[];
}

interface NewValue {
  readonly kind: RowKind;
  readonly value: Record<string, unknown>;
  readonly reason: string | null;
  readonly origin: { movementId: Id | null; importRunId: Id | null };
}

/** Carries out a plan: supersede, then restate, then insert, then tell the observers. */
async function carryOut(ctx: CommandContext, timeline: Declared, subjectId: Id, rows: readonly StoredRow[], plan: WritePlan, write: TimelineWrite['kind'], value: NewValue | null) {
  const { table } = timeline;
  const now = ctx.clock.now();
  const recordedBy = recorder(ctx);
  const sources = new Map(rows.map(row => [row.id, row]));
  const written = plan.write && value ? newId() : null;
  const restated = plan.restate.map(piece => ({ id: newId(), piece, source: sources.get(piece.source)! }));
  const replacement = written ?? restated[0]?.id ?? null;

  if (plan.supersede.length > 0) {
    await ctx.tx.update(table)
      .set({ supersededAt: now, supersededBy: replacement } as never)
      .where(and(ofOrganization(ctx, table), inArray(table.id, [...plan.supersede])));
  }
  const base = { organizationId: ctx.organization.id, subjectId, recordedAt: now, recordedBy };
  const inserts = restated.map(({ id, piece, source }) => ({
    ...valueOf(timeline, source),
    ...base,
    id,
    validFrom: piece.from,
    validTo: piece.to,
    kind: source.kind,
    reason: source.reason,
    movementId: source.movementId,
    importRunId: source.importRunId,
  }));
  if (written && plan.write && value) {
    inserts.push({
      ...value.value,
      ...base,
      id: written,
      validFrom: plan.write.from,
      validTo: plan.write.to,
      kind: value.kind,
      reason: value.reason,
      movementId: value.origin.movementId,
      importRunId: value.origin.importRunId,
    });
  }
  const inserted = inserts.length > 0
    ? await ctx.tx.insert(table).values(inserts as never).returning() as unknown as StoredRow[]
    : [];

  const change: TimelineWrite = { timeline: timeline.name, subjectId, kind: write, touched: plan.touched, written, superseded: plan.supersede };
  for (const observer of observers.values()) await observer(ctx, change);
  return { written: inserted.find(row => row.id === written) ?? null, change };
}

async function auditSubject(ctx: OperationContext, timeline: Declared, subjectId: Id): Promise<AuditSubject> {
  const anchors = timeline.anchors ? await timeline.anchors(ctx, subjectId) : {};
  return { ...anchors, kind: timeline.subject, id: subjectId };
}

function valueFields(timeline: Declared) {
  const columns = getTableColumns(timeline.table) as Record<string, AuditColumn>;
  return [timeline.table.validFrom, timeline.table.validTo, ...timeline.valueKeys.map(key => columns[key]!)];
}

type AuditColumn = AnyTimelineTable['validFrom'];

interface WriteInput<T> {
  readonly timeline: Declared;
  readonly input: T;
}

async function writeValue(
  ctx: CommandContext,
  timeline: Declared,
  input: ChangeInput<unknown> | CorrectionInput<unknown>,
  kind: RowKind,
  plan: (rows: readonly CurrentRow[], from: LocalDate) => WritePlan,
): Promise<TimelineEntry<unknown>> {
  const from = LocalDate.parse(input.from);
  const value: NewValue = {
    kind,
    value: checkValue(timeline, input.value),
    reason: checkReason(input.reason, kind === 'correction'),
    origin: checkOrigin(timeline, input.origin),
  };
  await assertGuarded(ctx, timeline);
  await lockSubject(ctx, timeline, input.subjectId);
  const rows = await currentRows(ctx, timeline, input.subjectId);
  const current = rows.map(row => ({ id: row.id, from: row.validFrom, to: row.validTo }));
  const { written } = await carryOut(ctx, timeline, input.subjectId, rows, plan(current, from), kind, value);
  await recordAuditEvent(ctx, {
    action: `${timeline.name}.${kind === 'change' ? 'changed' : 'corrected'}`,
    subject: await auditSubject(ctx, timeline, input.subjectId),
    ...(value.reason ? { reason: value.reason } : {}),
    changes: [{ table: timeline.table, id: written!.id, fields: valueFields(timeline) }],
  });
  return entryOf(timeline, written!);
}

const changeCommand = defineCommand('timeline.change', async (ctx, { timeline, input }: WriteInput<ChangeInput<unknown>>) =>
  writeValue(ctx, timeline, input, 'change', planChange));

const correctCommand = defineCommand('timeline.correct', async (ctx, { timeline, input }: WriteInput<CorrectionInput<unknown>>) => {
  const to = input.to === undefined || input.to === null ? input.to : LocalDate.parse(input.to);
  return writeValue(ctx, timeline, input, 'correction', (rows, from) => planCorrection(rows, { from, to }));
});

const cancelCommand = defineCommand('timeline.cancelFuture', async (ctx, { timeline, input }: WriteInput<CancellationInput>) => {
  const from = LocalDate.parse(input.from);
  const reason = checkReason(input.reason, true)!;
  await assertGuarded(ctx, timeline);
  await lockSubject(ctx, timeline, input.subjectId);
  const rows = await currentRows(ctx, timeline, input.subjectId);
  const current = rows.map(row => ({ id: row.id, from: row.validFrom, to: row.validTo }));
  const plan = planCancellation(current, { from, today: today(ctx.clock, EARLIEST_ZONE) });
  await carryOut(ctx, timeline, input.subjectId, rows, plan, 'cancellation', null);
  const cancelled = rows.find(row => row.validFrom === from)!;
  await recordAuditEvent(ctx, {
    action: `${timeline.name}.change_cancelled`,
    subject: await auditSubject(ctx, timeline, input.subjectId),
    reason,
    changes: [{ table: timeline.table, id: cancelled.id, fields: [timeline.table.supersededAt] }],
  });
});

// ---------------------------------------------------------------------------------------------
// Reading

interface ReadArguments extends ReadInput {
  readonly timeline: Declared;
  readonly subjectIds: readonly Id[];
}

/** Where each subject's Timeline starts, as believed now or at `asKnownAt`. */
async function startsOf(ctx: OperationContext, timeline: Declared, subjectIds: readonly Id[], asKnownAt: Instant | undefined): Promise<Map<Id, LocalDate>> {
  const { table } = timeline;
  const rows = await ctx.tx.select({
    subjectId: table.subjectId,
    knownFrom: sql<LocalDate>`min(${table.validFrom})`.mapWith(table.validFrom),
  }).from(table)
    .where(and(ofOrganization(ctx, table), inArray(table.subjectId, [...subjectIds]), believed(table, asKnownAt)))
    .groupBy(table.subjectId);
  return new Map(rows.map(row => [row.subjectId as Id, row.knownFrom as LocalDate]));
}

const readQuery = defineQuery('timeline.at', async (ctx, { timeline, subjectIds, date, asKnownAt }: ReadArguments) => {
  const day = LocalDate.parse(date);
  const readings = new Map<Id, TimelineReading<unknown>>();
  const unique = [...new Set(subjectIds)];
  if (unique.length === 0) return readings;
  const { table } = timeline;
  const rows = await ctx.tx.select().from(table).where(and(
    ofOrganization(ctx, table),
    inArray(table.subjectId, unique),
    believed(table, asKnownAt),
    lte(table.validFrom, day),
    or(isNull(table.validTo), gt(table.validTo, day)),
  )) as unknown as StoredRow[];
  const found = new Map(rows.map(row => [row.subjectId, row]));
  const missing = unique.filter(id => !found.has(id));
  const starts = missing.length > 0 ? await startsOf(ctx, timeline, missing, asKnownAt) : new Map<Id, LocalDate>();
  for (const subjectId of unique) {
    const row = found.get(subjectId);
    readings.set(subjectId, row
      ? { state: 'known', timeline: timeline.name, subjectId, ...entryOf(timeline, row) }
      : { state: 'unknown', timeline: timeline.name, subjectId, knownFrom: starts.get(subjectId) ?? null });
  }
  return readings;
});

interface HistoryArguments {
  readonly timeline: Declared;
  readonly subjectId: Id;
  readonly asKnownAt?: Instant;
  readonly includeSuperseded?: boolean;
}

const historyQuery = defineQuery('timeline.history', async (ctx, { timeline, subjectId, asKnownAt, includeSuperseded }: HistoryArguments) => {
  const { table } = timeline;
  const subject = and(ofOrganization(ctx, table), eq(table.subjectId, subjectId));
  const rows = await ctx.tx.select().from(table)
    .where(and(subject, believed(table, asKnownAt)))
    .orderBy(asc(table.validFrom)) as unknown as StoredRow[];
  const superseded = includeSuperseded
    ? await ctx.tx.select().from(table)
      .where(and(subject, isNotNull(table.supersededAt), ...(asKnownAt === undefined ? [] : [lte(table.supersededAt, asKnownAt)])))
      .orderBy(asc(table.recordedAt), asc(table.validFrom)) as unknown as StoredRow[]
    : [];
  return {
    timeline: timeline.name,
    subjectId,
    knownFrom: rows[0]?.validFrom ?? null,
    rows: rows.map(row => entryOf(timeline, row)),
    superseded: superseded.map(row => ({ ...entryOf(timeline, row), supersededAt: row.supersededAt!, supersededBy: row.supersededBy })),
  } satisfies TimelineHistory<unknown>;
});

// ---------------------------------------------------------------------------------------------
// Pinning, for Period Locks

/**
 * The pins of readings a closed artifact used, checked to be still believed. Takes each subject's
 * writer lock first, so no write can slip between the check and the caller's commit; a reading
 * whose row was superseded since it was read is a `version_conflict`. An `unknown` reading pins its
 * subject with no row. Kernel: the `periods` module calls it when a period is locked.
 */
export async function pinReadings(ctx: CommandContext, readings: readonly TimelineReading<unknown>[]): Promise<Pin[]> {
  const known = readings.filter((reading): reading is KnownReading<unknown> => reading.state === 'known');
  const byTimeline = new Map<string, KnownReading<unknown>[]>();
  for (const reading of known) byTimeline.set(reading.timeline, [...(byTimeline.get(reading.timeline) ?? []), reading]);
  const pins: Pin[] = [];
  for (const name of [...byTimeline.keys()].sort()) {
    const timeline = declared.get(name);
    if (!timeline) throw new HuvelaError('invalid_input', { message: `No Timeline is declared as ${name}` });
    const group = byTimeline.get(name)!;
    const ids = [...new Set(group.map(reading => reading.id))];
    for (const subjectId of [...new Set(group.map(reading => reading.subjectId))].sort()) await lockSubject(ctx, timeline, subjectId);
    const { table } = timeline;
    const rows = await ctx.tx.select({ id: table.id, subjectId: table.subjectId }).from(table)
      .where(and(ofOrganization(ctx, table), inArray(table.id, ids), isNull(table.supersededAt)));
    if (rows.length !== ids.length) {
      throw new HuvelaError('version_conflict', {
        i18nKey: 'huvela.timeline.errors.reading_superseded',
        message: `A row of ${name} read for this period changed since it was read`,
      });
    }
    for (const row of rows) pins.push({ timeline: name, subjectId: row.subjectId as Id, rowId: row.id as Id });
  }
  const unknown = readings.filter((reading): reading is UnknownReading => reading.state === 'unknown');
  for (const reading of unknown) {
    const timeline = declared.get(reading.timeline);
    if (!timeline) throw new HuvelaError('invalid_input', { message: `No Timeline is declared as ${reading.timeline}` });
    if (pins.some(pin => pin.timeline === reading.timeline && pin.subjectId === reading.subjectId)) continue;
    await lockSubject(ctx, timeline, reading.subjectId);
    pins.push({ timeline: reading.timeline, subjectId: reading.subjectId, rowId: null });
  }
  return pins;
}
