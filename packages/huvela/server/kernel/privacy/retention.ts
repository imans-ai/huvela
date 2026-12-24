/**
 * Retention states (ADR 0011). A record is a Person's data under one processing activity at one
 * Legal Entity, or one instance of it (a Candidacy, ADR 0072) when the owner names one: then each
 * instance ends, resumes, is held and is disposed of on its own clock. A record is `active` until
 * its owner says its purpose ended (`endPurpose`, with the day it ended); it is then
 * `retained_restricted`: out of search, analytics and automation, readable only with
 * `huvela.restricted.view` and a logged reason, and due for disposal when its period
 * (`max(minimum, organization ?? default ?? 0)` months) has run from that day. The disposal path
 * makes it `disposed`.
 *
 * Hidden here: the legal minimum and default period from the Country Pack, the Organization's
 * period and whether it was confirmed, the due date and its sweep through the scheduler, and who
 * may see a restricted record.
 */
import { type SQL, and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DataClass } from '../../db/schema/columns';
import { recordAuditEvent, writeAccessLog } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id, SubjectKind, SubjectRef } from '../ids';
import { cancel, schedule } from '../scheduler';
import { type LegalEntityView, getLegalEntity } from '../structure';
import { type LocalDate, TimeZone } from '../time';
import { confirmedMonths } from './confirmation';
import { awaitsConfirmation, retentionDue } from './domain/retention';
import { notFound, refuse } from './errors';
import { checkInstanceKind, instanceOf, instanceValues, sameInstance, storedInstance } from './instances';
import { privacyToday, retentionStateKind } from './kinds';
import { legalMinimum } from './minima';
import { organizationMonths } from './overlay';
import { RESTRICTED_VIEW, requirePermission } from './permissions';
import { declarationOf } from './registry';
import { type RetentionStateCode, retentionState } from './schema';
import { countingActivity, hasObjected } from './statistics';
import { sweepWork } from './work';

/**
 * Which record: a Person's data under one activity at one Legal Entity, or, when `instance` is
 * named, one instance of it (`{ kind: 'recruiting_candidacy', id }`, a registered subject kind).
 * An owner that keeps one clock per instance names it on every call; a reference without an
 * instance never reaches an instance's record.
 */
export interface RecordRef {
  readonly activity: string;
  readonly legalEntityId: Id;
  readonly personId: Id;
  readonly instance?: SubjectRef | null;
}

export interface RetentionView {
  readonly state: RetentionStateCode;
  /** The day the purpose ended; `null` while active. */
  readonly anchor: LocalDate | null;
  /** First day it may be disposed of; `null` while active or when retained without end. */
  readonly dueOn: LocalDate | null;
  /** The legal minimum it relies on awaits a specialist's validation. */
  readonly awaitingValidation: boolean;
}

type RetentionRow = typeof retentionState.$inferSelect;

const UTC = TimeZone.utc;

function registered(activity: string) {
  const entry = declarationOf(activity);
  if (!entry) throw refuse('invalid_input', 'unknown_activity', ['activity']);
  return entry;
}

export async function findRecord(ctx: OperationContext, record: RecordRef, options: { lock?: boolean } = {}): Promise<RetentionRow | null> {
  const query = ctx.tx.select().from(retentionState)
    .where(and(
      eq(retentionState.organizationId, ctx.organization.id),
      eq(retentionState.activity, record.activity),
      eq(retentionState.legalEntityId, record.legalEntityId),
      eq(retentionState.personId, record.personId),
      sameInstance(retentionState, instanceOf(record)),
    ));
  const [row] = await (options.lock ? query.for('update') : query);
  return row ?? null;
}

export interface Computed {
  readonly dueOn: LocalDate | null;
  readonly minimumMonths: number | null;
  readonly minimumPin: RetentionRow['minimumPin'];
  /** The minimum awaits a specialist's validation, or the pack's default period was not confirmed yet. */
  readonly awaitingValidation: boolean;
}

/**
 * The due date of a record from its anchor: the pack's minimum on the anchor's date, and the
 * Organization's period as it stands today or else the pack's default (never below the minimum).
 * Recomputed whenever disposal is considered, so a dataset upgrade, a new period or a confirmation
 * counts at once.
 */
export async function computeDue(ctx: OperationContext, entity: LegalEntityView, record: { activity: string; anchor: LocalDate }): Promise<Computed> {
  const { declaration } = registered(record.activity);
  const minimum = legalMinimum(entity, declaration.retention, record.anchor);
  const months = await organizationMonths(ctx, { legalEntityId: entity.id, activity: record.activity, on: privacyToday(ctx) });
  const proposesDefault = minimum !== null && (minimum.minimum.defaultMonths ?? null) !== null;
  const unconfirmed = proposesDefault
    && awaitsConfirmation(minimum.minimum, months, await confirmedMonths(ctx, { legalEntityId: entity.id, activity: record.activity }));
  return {
    dueOn: retentionDue({ anchor: record.anchor, minimum: minimum?.minimum ?? null, organizationMonths: months }),
    minimumMonths: minimum?.minimum.months ?? null,
    minimumPin: minimum?.pin ?? null,
    awaitingValidation: (minimum?.minimum.awaitingValidation ?? false) || unconfirmed,
  };
}

/**
 * Puts the sweep on the scheduler for the day a record falls due (one row per record, moved when its
 * due date moves). Whichever sweep runs first proposes every record due by then; the others find
 * them listed already.
 */
export async function scheduleSweep(ctx: CommandContext, recordId: Id, dueOn: LocalDate | null): Promise<void> {
  if (dueOn === null) return;
  await schedule(ctx, sweepWork, { subject: { kind: retentionStateKind, id: recordId }, key: `sweep:${recordId}`, due: { date: dueOn, timeZone: UTC }, payload: {} });
}

function view(row: RetentionRow | null): RetentionView {
  if (!row || row.state === 'active') return { state: 'active', anchor: null, dueOn: null, awaitingValidation: false };
  return { state: row.state, anchor: row.anchor, dueOn: row.dueOn, awaitingValidation: row.awaitingValidation };
}

/**
 * Says a record's purpose ended on `anchor` (the end of the relationship, the close of a case): it
 * becomes retained-restricted, and its disposal is scheduled for the day its retention ends. Called
 * by the owning module inside its own command. Saying it again moves the anchor; a disposed record
 * is refused (`domain_rule_violated`, `already_disposed`).
 */
export const endPurpose = defineCommand('privacy.endPurpose', async (ctx, input: RecordRef & { anchor: LocalDate }): Promise<RetentionView> => {
  registered(input.activity);
  const instance = instanceOf(input);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const existing = await findRecord(ctx, input, { lock: true });
  if (existing?.state === 'disposed') throw refuse('domain_rule_violated', 'already_disposed');
  const computed = await computeDue(ctx, entity, { activity: input.activity, anchor: input.anchor });
  let row: RetentionRow;
  if (existing) {
    [row] = await ctx.tx.update(retentionState)
      .set({ state: 'retained_restricted', anchor: input.anchor, ...computed, restrictedAt: existing.state === 'active' ? ctx.clock.now() : existing.restrictedAt, version: sql`${retentionState.version} + 1` })
      .where(eq(retentionState.id, existing.id))
      .returning() as [RetentionRow];
  }
  else {
    [row] = await ctx.tx.insert(retentionState).values({
      organizationId: ctx.organization.id,
      activity: input.activity,
      legalEntityId: entity.id,
      personId: input.personId,
      ...instanceValues(instance),
      state: 'retained_restricted',
      anchor: input.anchor,
      ...computed,
      restrictedAt: ctx.clock.now(),
    }).returning() as [RetentionRow];
  }
  await recordAuditEvent(ctx, {
    action: 'privacy.retention.restricted',
    subject: { kind: retentionStateKind, id: row.id, legalEntityId: entity.id, personId: input.personId },
    changes: [{ table: retentionState, id: row.id, fields: [{ column: retentionState.anchor, to: input.anchor }, { column: retentionState.dueOn, to: computed.dueOn }] }],
  });
  await scheduleSweep(ctx, row.id, computed.dueOn);
  return view(row);
});

/**
 * Says a retained record's purpose resumed (a rehire, a reopened case): it is active again and no
 * longer due. A disposed record cannot come back.
 */
export const resumePurpose = defineCommand('privacy.resumePurpose', async (ctx, input: RecordRef): Promise<RetentionView> => {
  registered(input.activity);
  const existing = await findRecord(ctx, input, { lock: true });
  if (!existing || existing.state === 'active') return view(existing);
  if (existing.state === 'disposed') throw refuse('domain_rule_violated', 'already_disposed');
  const [row] = await ctx.tx.update(retentionState)
    .set({ state: 'active', dueOn: null, version: sql`${retentionState.version} + 1` })
    .where(eq(retentionState.id, existing.id))
    .returning() as [RetentionRow];
  await recordAuditEvent(ctx, {
    action: 'privacy.retention.resumed',
    subject: { kind: retentionStateKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId },
    changes: [{ table: retentionState, id: row.id, fields: [{ column: retentionState.state, from: existing.state, to: 'active' }] }],
  });
  await cancel(ctx, sweepWork, { key: `sweep:${row.id}` });
  return view(row);
});

/** A record's retention state, for its owner to keep restricted records out of search and automation. */
export const retentionStateOf = defineQuery('privacy.retentionState', async (ctx, input: RecordRef): Promise<RetentionView> =>
  view(await findRecord(ctx, input)),
);

/** A Person's retention states across activities, Legal Entities and instances; `instance` only on an instance's record. */
export async function retentionStatesOf(ctx: OperationContext, personId: Id): Promise<(RecordRef & RetentionView)[]> {
  const rows = await ctx.tx.select().from(retentionState)
    .where(and(eq(retentionState.organizationId, ctx.organization.id), eq(retentionState.personId, personId)));
  return rows.filter(row => row.state !== 'active').map((row) => {
    const instance = storedInstance(row);
    return { activity: row.activity, legalEntityId: row.legalEntityId, personId: row.personId, ...(instance ? { instance } : {}), ...view(row) };
  });
}

/**
 * A predicate for an owner's query that keeps only active records of `activity`: the Person (and,
 * when given, the Legal Entity) column of the owner's table is matched against the retention
 * states. Put it in every search, list, analytic and automation over the activity's records. An
 * owner that keeps one record per instance passes its kind and the column holding the instance's
 * id, so a closed Candidacy hides only itself; without `instance` only the Person's records without
 * an instance count.
 *
 * ```ts
 * .where(and(eq(note.organizationId, ctx.organization.id), activeOnly(ctx, { activity: 'example.notes', person: note.personId })))
 * .where(activeOnly(ctx, { activity: 'recruiting.selection', person: candidacy.personId, instance: { kind: candidacyKind, id: candidacy.id } }))
 * ```
 */
export function activeOnly(ctx: OperationContext, input: {
  activity: string;
  person: AnyPgColumn;
  legalEntity?: AnyPgColumn;
  instance?: { kind: SubjectKind; id: AnyPgColumn };
}): SQL {
  registered(input.activity);
  if (input.instance) checkInstanceKind(input.instance.kind);
  return notExists(ctx.tx.select({ one: sql`1` }).from(retentionState).where(and(
    eq(retentionState.organizationId, ctx.organization.id),
    eq(retentionState.activity, input.activity),
    eq(retentionState.personId, input.person),
    input.legalEntity ? eq(retentionState.legalEntityId, input.legalEntity) : undefined,
    input.instance
      ? and(eq(retentionState.instanceKind, input.instance.kind), eq(retentionState.instanceId, input.instance.id))
      : isNull(retentionState.instanceId),
    inArray(retentionState.state, ['retained_restricted', 'disposed']),
  )));
}

export interface AdmitReadInput extends RecordRef {
  /** The classes the read returns, for the access log. */
  readonly dataClasses: readonly DataClass[];
  /** Why the restricted record is read; required when it is restricted. */
  readonly reason?: string | null;
  /**
   * The read is an aggregate of open-tier statistics (ADR 0162), not a read of the record: no
   * person is shown. See `admitRead`.
   */
  readonly aggregate?: boolean;
}

/**
 * Admits a read of one record: an active record passes and nothing is logged here (the access
 * projection logs it as usual); a retained-restricted one needs `huvela.restricted.view`
 * (`no_permission`) and a reason (`invalid_input`, `reason_required`), and the read is written to
 * the access log with the reason and every class it returns; a disposed one is `not_found`. The
 * owner calls it before reading a record whose state may be restricted.
 *
 * With `aggregate: true` the read counts the record in open-tier statistics and shows no person: it
 * is admitted for an active record and for a retained-restricted one without a Permission or a
 * reason (nothing is logged, nothing personal is returned), but only when the activity declares
 * `countsInOpenTierStatistics` (`domain_rule_violated`, `not_counted_in_statistics`) and the Person
 * has not objected (`domain_rule_violated`, `objected_to_statistics`). A disposed record is
 * `not_found`. For many records at once use `countedInStatistics` in the query.
 */
export const admitRead = defineQuery('privacy.admitRead', async (ctx, input: AdmitReadInput): Promise<{ state: Exclude<RetentionStateCode, 'disposed'> }> => {
  if (input.aggregate) countingActivity(input.activity);
  const row = await findRecord(ctx, input);
  if (input.aggregate) {
    if (await hasObjected(ctx, input)) throw refuse('domain_rule_violated', 'objected_to_statistics');
    if (row?.state === 'disposed') throw notFound('retention_state');
    return { state: row?.state === 'retained_restricted' ? 'retained_restricted' : 'active' };
  }
  if (!row || row.state === 'active') return { state: 'active' };
  if (row.state === 'disposed') throw notFound('retention_state');
  requirePermission(ctx, RESTRICTED_VIEW);
  const reason = input.reason?.trim() || null;
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  await writeAccessLog(ctx, {
    allowedBy: { rule: 'privacy.restricted' },
    access: 'read',
    dataClasses: input.dataClasses,
    subjects: { kind: retentionStateKind, ids: [row.id], personIds: [row.personId] },
    reason,
  });
  return { state: 'retained_restricted' };
});
