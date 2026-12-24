/**
 * Period Locks and Period Impacts (ADR 0006). An owner (the module that closes something: a
 * payroll competence, a time sheet) locks an interval with the Timeline readings it used; a later
 * write that changes a value inside a locked interval, for a subject the lock pinned, never alters
 * the closed artifact: it records a Period Impact the owner resolves, in an open period or by an
 * explicit, permissioned reopen. What a close means is the owner's business, not this module's.
 *
 * Most of what a closed time period used is not a Timeline (punches, treatments, holidays), so a
 * lock may also watch Watched Streams (ADR 0044): the writing module declares a stream with
 * `defineStream`, a lock lists `watches` beside its readings, and the writer calls `reportWrite`
 * in its own transaction; every lock watching that stream and subject over an overlapping interval
 * gets a Period Impact. The writer knows nothing of who watches.
 */
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type CommandOptions, type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind, subjectKinds } from '../ids';
import { type Instant, LocalDate } from '../time';
import { type Interval, type Pin, type TimelineReading, type TimelineWrite, observeTimelineWrites, pinReadings } from '../timeline';
import { IMPACT_RESOLUTIONS, type IMPACT_WRITES, type LOCK_STATES, periodImpact, periodLock, periodLockWatch } from './schema';

export type LockState = (typeof LOCK_STATES)[number];
export type ImpactWrite = (typeof IMPACT_WRITES)[number];
export type ImpactResolution = (typeof IMPACT_RESOLUTIONS)[number];

/** The owner's closed artifact: a registered-style kind code and its id. */
export interface ArtifactRef {
  readonly kind: string;
  readonly id: Id;
}

/** A Watched Stream and subject a lock lists beside its Timeline pins (ADR 0044). */
export interface StreamWatch {
  /** A stream declared with `defineStream` (`worktime.treatment`). */
  readonly stream: string;
  /** The relationship, or the Establishment or Legal Entity for shared facts (`calendar.day`). */
  readonly subjectId: Id;
}

/** What a writer reports it wrote: a snake_case kind of its own and the row's id. */
export interface StreamCause {
  readonly kind: string;
  readonly id: Id;
}

/** A write of a Watched Stream, reported by its writer in the transaction of the write. */
export interface StreamWrite {
  readonly stream: string;
  readonly subjectId: Id;
  /** First date the write touches. */
  readonly from: LocalDate;
  /** First date after what the write touches; `null` for open-ended. */
  readonly to: LocalDate | null;
  readonly cause: StreamCause;
}

/** A Watched Stream as declared; pass its `name` to `watches`, `reportWrite` and `isWatched`. */
export interface WatchedStream {
  readonly name: string;
}

/** A locked period of any owner, as `locksTouching` shows it to a writer previewing a change. */
export interface LockTouch {
  readonly lockId: Id;
  readonly owner: string;
  readonly kind: string;
  readonly from: LocalDate;
  /** First day after the period. */
  readonly to: LocalDate;
  readonly artifact: ArtifactRef;
}

export interface PeriodLockView {
  readonly id: Id;
  readonly owner: string;
  readonly kind: string;
  readonly from: LocalDate;
  /** First day after the period. */
  readonly to: LocalDate;
  readonly artifact: ArtifactRef;
  readonly pins: readonly Pin[];
  /** The streams and subjects whose reported writes inside the period raise an impact. */
  readonly watches: readonly StreamWatch[];
  readonly state: LockState;
  readonly lockedAt: Instant;
  readonly lockedBy: string;
  readonly reopened: { readonly at: Instant; readonly by: string; readonly reason: string } | null;
  readonly version: number;
}

export interface PeriodImpactView {
  readonly id: Id;
  readonly owner: string;
  readonly lock: { readonly id: Id; readonly kind: string; readonly from: LocalDate; readonly to: LocalDate; readonly artifact: ArtifactRef };
  /** The Timeline written; `null` for a reported stream write. */
  readonly timeline: string | null;
  /** The Watched Stream reported; `null` for a Timeline write. */
  readonly stream: string | null;
  /** What the writer reported it wrote; `null` for a Timeline write. */
  readonly cause: StreamCause | null;
  readonly subjectId: Id;
  /** The dates whose value changed. */
  readonly touched: Interval;
  /** `report` for a reported stream write; a Timeline write's kind otherwise. */
  readonly write: ImpactWrite;
  /** The Timeline row that carries the new value; `null` for a cancellation or a reported write. */
  readonly writtenRowId: Id | null;
  readonly supersededRowIds: readonly Id[];
  readonly recordedAt: Instant;
  readonly recordedBy: string;
  /** `null` while the owner has not resolved it. */
  readonly resolution: { readonly kind: ImpactResolution; readonly note: string | null; readonly at: Instant; readonly by: string } | null;
  readonly version: number;
}

export interface LockInput {
  /** What is closed, a snake_case code of the owner's (`competence`). */
  readonly kind: string;
  readonly from: LocalDate;
  /** First day after the period. */
  readonly to: LocalDate;
  readonly artifact: ArtifactRef;
  /** The Timeline readings the closed artifact used; `unknown` readings pin nothing. */
  readonly uses: readonly TimelineReading<unknown>[];
  /** Watched Streams and subjects whose later reported writes inside the period raise an impact. */
  readonly watches?: readonly StreamWatch[];
}

export interface PeriodOwnerDeclaration {
  /** The owning module (`payroll`). */
  readonly owner: string;
  /** The owner's own Permission that allows a reopen. */
  readonly reopenPermission: PermissionCode;
}

/** The operations of one owner: everything acts only on this owner's locks and impacts. */
export interface PeriodOwner {
  readonly owner: string;
  /** Locks an interval, pinning the rows the readings name; refused if one changed since it was read. */
  lock(ctx: Context, input: LockInput): Promise<PeriodLockView>;
  /** Reopens a lock, for a holder of the owner's Permission, with a reason; resolves its open impacts as `reopened`. */
  reopen(ctx: Context, input: { readonly lockId: Id; readonly reason: string }, options?: CommandOptions): Promise<PeriodLockView>;
  /** Settles an impact without reopening: `adjusted` in an open period, or `no_effect`. */
  resolveImpact(ctx: Context, input: { readonly impactId: Id; readonly resolution: Exclude<ImpactResolution, 'reopened'>; readonly note?: string }, options?: CommandOptions): Promise<PeriodImpactView>;
  /** The owner's impacts, oldest first: `open` (default), `resolved` or `all`, optionally of one lock. */
  impacts(ctx: Context, input?: { readonly state?: 'open' | 'resolved' | 'all'; readonly lockId?: Id }): Promise<PeriodImpactView[]>;
  /** The owner's locks, by start date: `locked` (default), `reopened` or `all`. */
  locks(ctx: Context, input?: { readonly state?: LockState | 'all' }): Promise<PeriodLockView[]>;
}

const OWNER = /^[a-z][a-z0-9-]*$/;
const CODE = /^[a-z][a-z0-9_]*$/;
/** The declarative grammar, `<module folder>.<snake_case>`, such as `worktime.declared_time`. */
const STREAM = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const owners = new Map<string, PeriodOwnerDeclaration>();
const streams = new Set<string>();

/**
 * Declares a Watched Stream once, at module load, in the module that writes its facts
 * (`defineStream('worktime.treatment')`). A lock watches only declared streams and `reportWrite`
 * refuses an undeclared one, so a misspelt name cannot hide a late write.
 */
export function defineStream(name: string): WatchedStream {
  if (typeof name !== 'string' || !STREAM.test(name)) throw new TypeError(`A Watched Stream is named "<module>.<snake_case>", not "${String(name)}"`);
  if (streams.has(name)) throw new TypeError(`Watched Stream ${name} is declared twice`);
  streams.add(name);
  return Object.freeze({ name });
}

export const periodLockKind = defineSubjectKind('period_lock');
export const periodImpactKind = defineSubjectKind('period_impact');

// ---------------------------------------------------------------------------------------------
// Views

type LockRow = typeof periodLock.$inferSelect;
type ImpactRow = typeof periodImpact.$inferSelect;
type WatchRow = typeof periodLockWatch.$inferSelect;

function lockView(row: LockRow, watches: readonly WatchRow[]): PeriodLockView {
  return {
    id: row.id,
    owner: row.owner,
    kind: row.kind,
    from: row.validFrom,
    to: row.validTo,
    artifact: { kind: row.artifactKind, id: row.artifactId },
    pins: row.pins,
    watches: watches
      .filter(watch => watch.lockId === row.id)
      .map(watch => ({ stream: watch.stream, subjectId: watch.subjectId }))
      .sort((left, right) => left.stream.localeCompare(right.stream) || left.subjectId.localeCompare(right.subjectId)),
    state: row.state,
    lockedAt: row.lockedAt,
    lockedBy: row.lockedBy,
    reopened: row.reopenedAt ? { at: row.reopenedAt, by: row.reopenedBy ?? '', reason: row.reopenReason ?? '' } : null,
    version: row.version,
  };
}

function impactView(row: ImpactRow, lock: LockRow): PeriodImpactView {
  return {
    id: row.id,
    owner: row.owner,
    lock: { id: lock.id, kind: lock.kind, from: lock.validFrom, to: lock.validTo, artifact: { kind: lock.artifactKind, id: lock.artifactId } },
    timeline: row.timeline,
    stream: row.stream,
    cause: row.stream !== null && row.causeKind !== null && row.writtenRowId !== null ? { kind: row.causeKind, id: row.writtenRowId } : null,
    subjectId: row.subjectId,
    touched: { from: row.validFrom, to: row.validTo },
    write: row.writeKind,
    writtenRowId: row.stream === null ? row.writtenRowId : null,
    supersededRowIds: row.supersededRowIds,
    recordedAt: row.recordedAt,
    recordedBy: row.recordedBy,
    resolution: row.resolution && row.resolvedAt
      ? { kind: row.resolution, note: row.resolutionNote, at: row.resolvedAt, by: row.resolvedBy ?? '' }
      : null,
    version: row.version,
  };
}

// ---------------------------------------------------------------------------------------------
// Helpers

function actorId(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

function statedReason(reason: string | undefined, required: boolean): string | null {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text === '') {
    if (required) throw new HuvelaError('invalid_input', { i18nKey: 'huvela.periods.errors.reason_required', message: 'A reopen states its reason' });
    return null;
  }
  if (text.length > 2000) throw new HuvelaError('invalid_input', { message: 'A reason has at most 2000 characters' });
  return text;
}

async function findLock(ctx: OperationContext, owner: string, lockId: Id, options: { lock?: boolean } = {}): Promise<LockRow> {
  const query = ctx.tx.select().from(periodLock)
    .where(and(eq(periodLock.organizationId, ctx.organization.id), eq(periodLock.owner, owner), eq(periodLock.id, lockId)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'period_lock' } });
  return row;
}

async function findImpact(ctx: OperationContext, owner: string, impactId: Id): Promise<ImpactRow> {
  const [row] = await ctx.tx.select().from(periodImpact)
    .where(and(eq(periodImpact.organizationId, ctx.organization.id), eq(periodImpact.owner, owner), eq(periodImpact.id, impactId)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'period_impact' } });
  return row;
}

async function watchesOf(ctx: OperationContext, lockIds: readonly Id[]): Promise<WatchRow[]> {
  if (lockIds.length === 0) return [];
  return ctx.tx.select().from(periodLockWatch)
    .where(and(eq(periodLockWatch.organizationId, ctx.organization.id), inArray(periodLockWatch.lockId, [...lockIds])));
}

function declaredStream(stream: unknown): string {
  if (typeof stream !== 'string' || !streams.has(stream)) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.periods.errors.unknown_stream',
      message: `"${String(stream)}" is not a declared Watched Stream`,
      details: { stream: String(stream) },
    });
  }
  return stream;
}

/** The watches of a lock, each stream declared, without repeats. */
function checkedWatches(watches: readonly StreamWatch[] | undefined): StreamWatch[] {
  const seen = new Set<string>();
  const result: StreamWatch[] = [];
  for (const watch of watches ?? []) {
    const stream = declaredStream(watch.stream);
    if (typeof watch.subjectId !== 'string' || watch.subjectId === '') throw new HuvelaError('invalid_input', { message: 'A watch names its subject' });
    const key = `${stream}|${watch.subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ stream, subjectId: watch.subjectId });
  }
  return result;
}

/** A reported or asked-about interval: at least one day, or open-ended. */
function checkedInterval(from: LocalDate, to: LocalDate | null): Interval {
  const start = LocalDate.parse(from);
  const end = to === null ? null : LocalDate.parse(to);
  if (end !== null && !(start < end)) throw new HuvelaError('invalid_input', { message: 'An interval covers at least one day', details: { from: start, to: end } });
  return { from: start, to: end };
}

/** Conditions on `period_lock_watch` for one stream and subject over an interval, on locked periods. */
function watchingConditions(ctx: OperationContext, stream: string, subjectId: Id, interval: Interval) {
  return and(
    eq(periodLockWatch.organizationId, ctx.organization.id),
    eq(periodLockWatch.stream, stream),
    eq(periodLockWatch.subjectId, subjectId),
    gt(periodLockWatch.validTo, interval.from),
    ...(interval.to === null ? [] : [lt(periodLockWatch.validFrom, interval.to)]),
    eq(periodLock.state, 'locked'),
  );
}

// ---------------------------------------------------------------------------------------------
// Commands and queries

interface OwnerInput<T> {
  readonly owner: PeriodOwnerDeclaration;
  readonly input: T;
}

const lockCommand = defineCommand('periods.lock', async (ctx, { owner, input }: OwnerInput<LockInput>) => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  if (!(from < to)) throw new HuvelaError('invalid_input', { message: 'A locked period covers at least one day', details: { from, to } });
  if (typeof input.kind !== 'string' || !CODE.test(input.kind)) throw new HuvelaError('invalid_input', { message: `A period kind is a snake_case code, not "${String(input.kind)}"` });
  if (!input.artifact || !CODE.test(input.artifact.kind)) throw new HuvelaError('invalid_input', { message: 'A Period Lock names the owner\'s closed artifact' });
  const pins = await pinReadings(ctx, input.uses ?? []);
  const watches = checkedWatches(input.watches);
  const now = ctx.clock.now();
  const [row] = await ctx.tx.insert(periodLock).values({
    organizationId: ctx.organization.id,
    owner: owner.owner,
    kind: input.kind,
    validFrom: from,
    validTo: to,
    artifactKind: input.artifact.kind,
    artifactId: input.artifact.id,
    pins,
    state: 'locked',
    lockedAt: now,
    lockedBy: actorId(ctx),
  }).returning();
  const watchRows = watches.length === 0
    ? []
    : await ctx.tx.insert(periodLockWatch).values(watches.map(watch => ({
        organizationId: ctx.organization.id,
        lockId: row!.id,
        stream: watch.stream,
        subjectId: watch.subjectId,
        validFrom: from,
        validTo: to,
      }))).returning();
  await recordAuditEvent(ctx, {
    action: 'periods.period.locked',
    subject: { kind: periodLockKind, id: row!.id },
    changes: [
      { table: periodLock, id: row!.id, fields: [periodLock.validFrom, periodLock.validTo, periodLock.pins, periodLock.state] },
      ...watchRows.map(watch => ({ table: periodLockWatch, id: watch.id, fields: [periodLockWatch.stream, periodLockWatch.subjectId] })),
    ],
  });
  return lockView(row!, watchRows);
});

const reopenCommand = defineCommand('periods.reopen', async (ctx, { owner, input }: OwnerInput<{ lockId: Id; reason: string }>) => {
  if (!ctx.can(owner.reopenPermission)) throw new HuvelaError('no_permission', { params: { permission: owner.reopenPermission } });
  const reason = statedReason(input.reason, true)!;
  const lock = await findLock(ctx, owner.owner, input.lockId, { lock: true });
  ctx.expectVersion(lock.version);
  if (lock.state !== 'locked') {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.periods.errors.not_locked', message: 'The period is not locked' });
  }
  const now = ctx.clock.now();
  const by = actorId(ctx);
  const [row] = await ctx.tx.update(periodLock)
    .set({ state: 'reopened', reopenedAt: now, reopenedBy: by, reopenReason: reason, version: sql`${periodLock.version} + 1` })
    .where(eq(periodLock.id, lock.id))
    .returning();
  await ctx.tx.update(periodImpact)
    .set({ resolution: 'reopened', resolvedAt: now, resolvedBy: by, resolutionNote: reason, version: sql`${periodImpact.version} + 1` })
    .where(and(eq(periodImpact.organizationId, ctx.organization.id), eq(periodImpact.lockId, lock.id), isNull(periodImpact.resolution)));
  await recordAuditEvent(ctx, {
    action: 'periods.period.reopened',
    subject: { kind: periodLockKind, id: lock.id },
    reason,
    changes: [{ table: periodLock, id: lock.id, fields: [{ column: periodLock.state, from: lock.state, to: 'reopened' }] }],
  });
  return lockView(row!, await watchesOf(ctx, [lock.id]));
});

const resolveCommand = defineCommand('periods.resolveImpact', async (ctx, { owner, input }: OwnerInput<{ impactId: Id; resolution: ImpactResolution; note?: string }>) => {
  if (input.resolution === 'reopened' || !(IMPACT_RESOLUTIONS as readonly string[]).includes(input.resolution)) {
    throw new HuvelaError('invalid_input', { message: 'An impact is resolved as adjusted or no_effect; reopening resolves it as reopened' });
  }
  const note = statedReason(input.note, false);
  const impact = await findImpact(ctx, owner.owner, input.impactId);
  ctx.expectVersion(impact.version);
  if (impact.resolution !== null) {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.periods.errors.already_resolved', message: 'The impact is already resolved' });
  }
  const [row] = await ctx.tx.update(periodImpact)
    .set({ resolution: input.resolution, resolvedAt: ctx.clock.now(), resolvedBy: actorId(ctx), resolutionNote: note, version: sql`${periodImpact.version} + 1` })
    .where(eq(periodImpact.id, impact.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'periods.impact.resolved',
    subject: { kind: periodImpactKind, id: impact.id },
    ...(note ? { reason: note } : {}),
    changes: [{ table: periodImpact, id: impact.id, fields: [{ column: periodImpact.resolution, from: null, to: input.resolution }] }],
  });
  return impactView(row!, await findLock(ctx, owner.owner, impact.lockId));
});

const impactsQuery = defineQuery('periods.impacts', async (ctx, { owner, input }: OwnerInput<{ state?: 'open' | 'resolved' | 'all'; lockId?: Id }>) => {
  const state = input.state ?? 'open';
  const rows = await ctx.tx.select({ impact: periodImpact, lock: periodLock }).from(periodImpact)
    .innerJoin(periodLock, and(eq(periodLock.organizationId, periodImpact.organizationId), eq(periodLock.id, periodImpact.lockId)))
    .where(and(
      eq(periodImpact.organizationId, ctx.organization.id),
      eq(periodImpact.owner, owner.owner),
      ...(state === 'open' ? [isNull(periodImpact.resolution)] : state === 'resolved' ? [isNotNull(periodImpact.resolution)] : []),
      ...(input.lockId ? [eq(periodImpact.lockId, input.lockId)] : []),
    ))
    .orderBy(asc(periodImpact.recordedAt), asc(periodImpact.id));
  return rows.map(row => impactView(row.impact, row.lock));
});

const locksQuery = defineQuery('periods.locks', async (ctx, { owner, input }: OwnerInput<{ state?: LockState | 'all' }>) => {
  const state = input.state ?? 'locked';
  const rows = await ctx.tx.select().from(periodLock)
    .where(and(
      eq(periodLock.organizationId, ctx.organization.id),
      eq(periodLock.owner, owner.owner),
      ...(state === 'all' ? [] : [eq(periodLock.state, state)]),
    ))
    .orderBy(asc(periodLock.validFrom), asc(periodLock.id));
  const watches = await watchesOf(ctx, rows.map(row => row.id));
  return rows.map(row => lockView(row, watches));
});

/**
 * Declares a module as an owner of Period Locks and returns its operations.
 *
 * ```ts
 * export const payrollPeriods = definePeriodOwner({ owner: 'payroll', reopenPermission: 'huvela.payroll.reopen' });
 * const reading = await assignment.at(ctx, { subjectId, date });
 * await payrollPeriods.lock(ctx, { kind: 'competence', from, to, artifact: { kind: 'payroll_run', id: run.id }, uses: [reading] });
 * const open = await payrollPeriods.impacts(ctx);
 * ```
 */
export function definePeriodOwner(declaration: PeriodOwnerDeclaration): PeriodOwner {
  if (!OWNER.test(declaration.owner)) throw new TypeError(`A Period Lock owner is a module name, not "${declaration.owner}"`);
  if (owners.has(declaration.owner)) throw new TypeError(`Period owner ${declaration.owner} is declared twice`);
  owners.set(declaration.owner, declaration);
  const owner = declaration;
  return Object.freeze({
    owner: owner.owner,
    lock: (ctx, input) => lockCommand(ctx, { owner, input }),
    reopen: (ctx, input, options) => reopenCommand(ctx, { owner, input }, options),
    resolveImpact: (ctx, input, options) => resolveCommand(ctx, { owner, input }, options),
    impacts: (ctx, input = {}) => impactsQuery(ctx, { owner, input }),
    locks: (ctx, input = {}) => locksQuery(ctx, { owner, input }),
  } satisfies PeriodOwner);
}

// ---------------------------------------------------------------------------------------------
// Reading across owners

/**
 * Whether any owner's locked period watches the stream for the subject over the interval: for a
 * writer that warns before changing something in use (such as reopening a Goal Result).
 */
export const isWatched = defineQuery('periods.isWatched', async (ctx, input: { stream: string; subjectId: Id; interval: Interval }): Promise<boolean> => {
  const stream = declaredStream(input.stream);
  const interval = checkedInterval(input.interval.from, input.interval.to);
  const [row] = await ctx.tx.select({ id: periodLockWatch.id }).from(periodLockWatch)
    .innerJoin(periodLock, and(eq(periodLock.organizationId, periodLockWatch.organizationId), eq(periodLock.id, periodLockWatch.lockId)))
    .where(watchingConditions(ctx, stream, input.subjectId, interval))
    .limit(1);
  return row !== undefined;
});

/**
 * The locked periods of every owner that pinned the subject on the Timeline and meet the interval:
 * exactly the locks a write there would raise an impact on. For a writer previewing a retroactive
 * change; it never changes a lock. Other subjects' pins stay hidden.
 */
export const locksTouching = defineQuery('periods.locksTouching', async (ctx, input: { timeline: string; subjectId: Id; interval: Interval }): Promise<LockTouch[]> => {
  if (typeof input.timeline !== 'string' || input.timeline === '') throw new HuvelaError('invalid_input', { message: 'locksTouching names a Timeline' });
  const interval = checkedInterval(input.interval.from, input.interval.to);
  const rows = await ctx.tx.select().from(periodLock).where(and(
    eq(periodLock.organizationId, ctx.organization.id),
    eq(periodLock.state, 'locked'),
    gt(periodLock.validTo, interval.from),
    ...(interval.to === null ? [] : [lt(periodLock.validFrom, interval.to)]),
    sql`${periodLock.pins} @> ${JSON.stringify([{ timeline: input.timeline, subjectId: input.subjectId }])}::jsonb`,
  )).orderBy(asc(periodLock.validFrom), asc(periodLock.owner), asc(periodLock.id));
  return rows.map(row => ({
    lockId: row.id,
    owner: row.owner,
    kind: row.kind,
    from: row.validFrom,
    to: row.validTo,
    artifact: { kind: row.artifactKind, id: row.artifactId },
  }));
});

// ---------------------------------------------------------------------------------------------
// Detecting impacts

/** Records one Period Impact per lock whose interval and pins a Timeline write touched. */
async function recordImpacts(ctx: CommandContext, write: TimelineWrite): Promise<void> {
  const { touched } = write;
  const locks = await ctx.tx.select().from(periodLock).where(and(
    eq(periodLock.organizationId, ctx.organization.id),
    eq(periodLock.state, 'locked'),
    gt(periodLock.validTo, touched.from),
    ...(touched.to === null ? [] : [lt(periodLock.validFrom, touched.to)]),
    sql`${periodLock.pins} @> ${JSON.stringify([{ timeline: write.timeline, subjectId: write.subjectId }])}::jsonb`,
  ));
  if (locks.length === 0) return;
  const now = ctx.clock.now();
  await ctx.tx.insert(periodImpact).values(locks.map(lock => ({
    organizationId: ctx.organization.id,
    lockId: lock.id,
    owner: lock.owner,
    timeline: write.timeline,
    subjectId: write.subjectId,
    validFrom: touched.from,
    validTo: touched.to,
    writeKind: write.kind,
    writtenRowId: write.written,
    supersededRowIds: [...write.superseded],
    recordedAt: now,
    recordedBy: actorId(ctx),
  })));
}

/**
 * Reports a write of a Watched Stream, in the writer's own command and transaction (ADR 0044):
 * records one Period Impact on every locked period that watches this stream and subject over an
 * overlapping interval, and returns how many. It is not a command of its own: the writer's audit
 * event covers the write, and nothing is recorded when no lock watches.
 *
 * ```ts
 * await reportWrite(ctx, { stream: 'worktime.treatment', subjectId: relationshipId, from: date, to: LocalDate.addDays(date, 1), cause: { kind: 'treatment', id: treatment.id } });
 * ```
 */
export async function reportWrite(ctx: CommandContext, write: StreamWrite): Promise<number> {
  const stream = declaredStream(write.stream);
  if (!write.cause || typeof write.cause.kind !== 'string' || !CODE.test(write.cause.kind) || typeof write.cause.id !== 'string') {
    throw new HuvelaError('invalid_input', { message: 'A reported write names its cause: a snake_case kind and an id' });
  }
  const interval = checkedInterval(write.from, write.to);
  const watched = await ctx.tx.select({ lockId: periodLock.id, owner: periodLock.owner }).from(periodLockWatch)
    .innerJoin(periodLock, and(eq(periodLock.organizationId, periodLockWatch.organizationId), eq(periodLock.id, periodLockWatch.lockId)))
    .where(watchingConditions(ctx, stream, write.subjectId, interval));
  if (watched.length === 0) return 0;
  const now = ctx.clock.now();
  await ctx.tx.insert(periodImpact).values(watched.map(lock => ({
    organizationId: ctx.organization.id,
    lockId: lock.lockId,
    owner: lock.owner,
    timeline: null,
    stream,
    causeKind: write.cause.kind,
    subjectId: write.subjectId,
    validFrom: interval.from,
    validTo: interval.to,
    writeKind: 'report' as const,
    writtenRowId: write.cause.id,
    supersededRowIds: [],
    recordedAt: now,
    recordedBy: actorId(ctx),
  })));
  return watched.length;
}

/** Called once by the module's composition file: subject kinds, and impact detection on writes. */
export function registerPeriods(): void {
  subjectKinds.register(periodLockKind, 'periods');
  subjectKinds.register(periodImpactKind, 'periods');
  observeTimelineWrites('periods.impacts', recordImpacts);
}
