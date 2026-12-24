/**
 * The life of a 1:1 Series: started by a manager (`manager_report`, active at once) or proposed to
 * the other person (`skip_level`, `peer`, `mentor`, active once accepted); ended by a participant,
 * declined, or ended by a change of reporting line (a reaction to `people.management.changed.v1`,
 * never a command), which opens the series with the new manager and moves the report's open action
 * items to it. The outgoing manager may write one handover note; the report may share the ended
 * series' Shared Notes with the new manager. `learning`'s mentoring opens and ends a `mentor`
 * series through `openMentorSeries` and `endMentorSeries`.
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE, requirePermission } from '../templates/common';
import { reachForWrite } from './access';
import { ITEM_LIMIT, NOTE_LIMIT, type SeriesRow, notFound, pairKeyOf, refuse, seriesSubject, textOf } from './common';
import { CADENCES, type Cadence, type EndReason, SERIES_KINDS, type SeriesKind, itemsToCarry, startsActive } from './domain/series';
import { performanceActionItem, performanceHandoverNote, performanceOneOnOneSeries } from './schema';

import { performanceDefaultsOf } from '../settings-store';

const s = performanceOneOnOneSeries;

/** Today, as the group reads it (the day a series starts or ends). */
export const meetingsToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

function cadenceOf(value: unknown): Cadence {
  if (typeof value === 'string' && (CADENCES as readonly string[]).includes(value)) return value as Cadence;
  throw refuse('invalid_input', 'meetings.unknown_cadence', ['cadence']);
}

function kindOf(value: unknown): SeriesKind {
  if (typeof value === 'string' && (SERIES_KINDS as readonly string[]).includes(value)) return value as SeriesKind;
  throw refuse('invalid_input', 'meetings.unknown_kind', ['kind']);
}

/** The Person of a relationship, or `null`. */
async function personOfRelationship(ctx: OperationContext, relationshipId: Id | null): Promise<Id | null> {
  if (!relationshipId) return null;
  return (await people(ctx).employment(ctx, { relationshipId }))?.personId ?? null;
}

const inForce = (facts: { start: LocalDate; end: LocalDate | null }, on: LocalDate) => LocalDate.compare(facts.start, on) <= 0 && (facts.end === null || LocalDate.compare(facts.end, on) >= 0);

/** The live (not ended) series of a pair and kind, if any. */
async function liveSeries(ctx: OperationContext, a: Id, b: Id, kind: SeriesKind): Promise<SeriesRow | null> {
  const [row] = await ctx.tx.select().from(s)
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.pairKey, pairKeyOf(a, b, kind)), inArray(s.state, ['proposed', 'active'])));
  return row ?? null;
}

interface NewSeries {
  readonly personAId: Id;
  readonly personBId: Id;
  readonly relationshipAId: Id | null;
  readonly relationshipBId: Id;
  readonly legalEntityId: Id;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly active: boolean;
  readonly startedOn: LocalDate;
  readonly predecessorId?: Id | null;
  readonly programmeRef?: string | null;
}

/** Writes a new series and its audit event (also the group's demo, for a series of people who are not personas). */
export async function insertSeries(ctx: CommandContext, input: NewSeries, reason?: string): Promise<SeriesRow> {
  const id = newId();
  const [row] = await ctx.tx.insert(s).values({
    id,
    organizationId: ctx.organization.id,
    personAId: input.personAId,
    personBId: input.personBId,
    relationshipAId: input.relationshipAId,
    relationshipBId: input.relationshipBId,
    legalEntityId: input.legalEntityId,
    kind: input.kind,
    cadence: input.cadence,
    state: input.active ? 'active' : 'proposed',
    pairKey: pairKeyOf(input.personAId, input.personBId, input.kind),
    startedOn: input.startedOn,
    predecessorId: input.predecessorId ?? null,
    programmeRef: input.programmeRef ?? null,
    updatedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: input.active ? 'performance.series.started' : 'performance.series.proposed',
    subject: seriesSubject(row!),
    ...(reason ? { reason } : {}),
    changes: [{ table: s, id, fields: [s.kind, s.cadence, s.state, s.personAId, s.personBId] }],
  });
  return row!;
}

export interface StartSeriesInput {
  readonly kind: SeriesKind;
  /** The other person's relationship: the report, the colleague, the mentee. */
  readonly relationshipId: Id;
  readonly cadence?: Cadence | null;
}

export interface SeriesChanged {
  readonly id: Id;
  readonly state: SeriesRow['state'];
  readonly version: number;
}

const changed = (row: SeriesRow): SeriesChanged => ({ id: row.id, state: row.state, version: row.version });

/**
 * Starts a series with another person. A manager starts a `manager_report` series with a current
 * direct report, active at once; a `skip_level` series is proposed by the report's second-level
 * manager; `peer` and `mentor` series are proposed to a colleague. One live series per pair and kind.
 */
export const startSeries = defineCommand('performance.startSeries', async (ctx, input: StartSeriesInput): Promise<SeriesChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const kind = kindOf(input.kind);
  const cadence = input.cadence == null ? (await performanceDefaultsOf(ctx)).defaults.cadence : cadenceOf(input.cadence);
  const actorPersonId = await linkedPersonOf(ctx);
  if (actorPersonId === null) throw refuse('no_access', 'meetings.no_person');
  const on = meetingsToday(ctx);
  const other = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!other || !inForce(other, on)) throw refuse('invalid_input', 'meetings.relationship_not_in_force', ['relationshipId']);
  if (other.personId === actorPersonId) throw refuse('invalid_input', 'meetings.series_with_oneself', ['relationshipId']);
  let relationshipAId: Id | null = null;
  if (kind === 'manager_report' || kind === 'skip_level') {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: other.relationshipId, on, ...(kind === 'skip_level' ? { level: 2 } : {}) });
    if (await personOfRelationship(ctx, manager.relationshipId) !== actorPersonId) {
      throw refuse('no_access', kind === 'manager_report' ? 'meetings.not_line_manager' : 'meetings.not_second_level');
    }
    relationshipAId = manager.relationshipId;
  }
  else {
    relationshipAId = (await people(ctx).relationshipsOf(ctx, { personId: actorPersonId, on }))[0]?.relationshipId ?? null;
  }
  if (await liveSeries(ctx, actorPersonId, other.personId, kind)) throw refuse('domain_rule_violated', 'meetings.series_exists');
  const row = await insertSeries(ctx, {
    personAId: actorPersonId,
    personBId: other.personId,
    relationshipAId,
    relationshipBId: other.relationshipId,
    legalEntityId: other.legalEntityId,
    kind,
    cadence,
    active: startsActive(kind, 'command'),
    startedOn: on,
  });
  return changed(row);
});

/** The other person accepts a proposed series; it starts today. */
export const acceptSeries = defineCommand('performance.acceptSeries', async (ctx, input: { seriesId: Id }): Promise<SeriesChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, side } = await reachForWrite(ctx, input.seriesId, { states: ['proposed'] });
  ctx.expectVersion(row.version);
  if (side !== 'b') throw refuse('domain_rule_violated', 'meetings.counterpart_accepts');
  const [updated] = await ctx.tx.update(s)
    .set({ state: 'active', startedOn: meetingsToday(ctx), updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(s.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.series.accepted',
    subject: seriesSubject(row),
    changes: [{ table: s, id: row.id, fields: [{ column: s.state, from: 'proposed', to: 'active' }, s.startedOn] }],
  });
  return changed(updated!);
});

/** Ends the series in the given state, today or on a given date. */
async function closeSeries(ctx: CommandContext, row: SeriesRow, reason: EndReason, on: LocalDate, why?: string): Promise<SeriesRow> {
  const [updated] = await ctx.tx.update(s)
    .set({ state: 'ended', endReason: reason, endedOn: on, updatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(s.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: reason === 'declined' ? 'performance.series.declined' : 'performance.series.ended',
    subject: seriesSubject(row),
    ...(why ? { reason: why } : {}),
    changes: [{ table: s, id: row.id, fields: [{ column: s.state, from: row.state, to: 'ended' }, { column: s.endReason, to: reason }, s.endedOn] }],
  });
  return updated!;
}

/**
 * A participant ends the series (the other person declining a proposal ends it as `declined`). The
 * history stays with both; a series of a manager also ends by itself with the reporting line.
 */
export const endSeries = defineCommand('performance.endSeries', async (ctx, input: { seriesId: Id }): Promise<SeriesChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { row, side } = await reachForWrite(ctx, input.seriesId, { states: ['proposed', 'active'] });
  ctx.expectVersion(row.version);
  const reason: EndReason = row.state === 'proposed' && side === 'b' ? 'declined' : 'ended_by_participant';
  return changed(await closeSeries(ctx, row, reason, meetingsToday(ctx)));
});

/**
 * The outgoing manager of a series ended by a change of reporting line writes its one handover
 * note, which the report always sees and the new manager is shown. Allowed while their 30 days last.
 */
export const writeHandoverNote = defineCommand('performance.writeHandoverNote', async (ctx, input: { seriesId: Id; body: string }): Promise<{ readonly id: Id; readonly seriesId: Id }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const body = textOf(input.body, 'body', NOTE_LIMIT, { required: true })!;
  const { row, actorPersonId } = await reachForWrite(ctx, input.seriesId, { roles: ['former_participant'], states: ['ended'] });
  const [existing] = await ctx.tx.select({ id: performanceHandoverNote.id }).from(performanceHandoverNote)
    .where(and(eq(performanceHandoverNote.organizationId, ctx.organization.id), eq(performanceHandoverNote.seriesId, row.id)));
  if (existing) throw refuse('domain_rule_violated', 'meetings.handover_written');
  return { id: await insertHandoverNote(ctx, row, actorPersonId, body), seriesId: row.id };
});

/** Writes the handover note of an ended series and its audit event. */
export async function insertHandoverNote(ctx: CommandContext, row: SeriesRow, authorPersonId: Id, body: string): Promise<Id> {
  const id = newId();
  await ctx.tx.insert(performanceHandoverNote).values({ id, organizationId: ctx.organization.id, seriesId: row.id, authorPersonId, body, writtenAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'performance.handover_note.written',
    subject: seriesSubject(row),
    changes: [{ table: performanceHandoverNote, id, fields: [performanceHandoverNote.body] }],
  });
  return id;
}

/**
 * The report shares the Shared Notes and agenda of an ended series with the manager of an active
 * series of theirs: the history passes to a new manager only by the report's consent. Author Notes
 * never pass.
 */
export const shareHistory = defineCommand('performance.shareHistory', async (ctx, input: { seriesId: Id; withSeriesId: Id }): Promise<SeriesChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const source = await reachForWrite(ctx, input.seriesId, { states: ['ended'] });
  ctx.expectVersion(source.row.version);
  if (source.side !== 'b') throw refuse('domain_rule_violated', 'meetings.report_shares');
  const target = await reachForWrite(ctx, input.withSeriesId);
  if (target.side !== 'b' || target.row.personAId === source.row.personAId || target.row.id === source.row.id) {
    throw refuse('invalid_input', 'meetings.share_target', ['withSeriesId']);
  }
  if (source.row.sharedWithId !== null) throw refuse('domain_rule_violated', 'meetings.already_shared');
  const [updated] = await ctx.tx.update(s)
    .set({ sharedWithId: target.row.id, sharedAt: ctx.clock.now(), updatedAt: ctx.clock.now(), version: source.row.version + 1 })
    .where(eq(s.id, source.row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.series.history_shared',
    subject: seriesSubject(source.row),
    changes: [{ table: s, id: source.row.id, fields: [{ column: s.sharedWithId, to: target.row.id }, s.sharedAt] }],
  });
  return changed(updated!);
});

export interface ManagerChangeReport {
  readonly ended: readonly Id[];
  readonly opened: readonly Id[];
}

/**
 * The reaction to a change of reporting line (`people.management.changed.v1`): every active
 * `manager_report` series of the given relationships (all of them when none are named) whose
 * manager is no longer the report's manager on `on` ends on that day; the series with the new
 * manager is opened (or the live one reused) and the report's open action items move to it. The
 * report keeps everything; the outgoing manager keeps their own Author Notes for 30 days.
 * Idempotent: an ended series is left alone.
 */
export async function reconcileManagerSeries(ctx: CommandContext, input: { relationshipIds: readonly Id[] | null; on: LocalDate }): Promise<ManagerChangeReport> {
  const conditions = [eq(s.organizationId, ctx.organization.id), eq(s.kind, 'manager_report'), eq(s.state, 'active')];
  if (input.relationshipIds !== null) {
    if (input.relationshipIds.length === 0) return { ended: [], opened: [] };
    conditions.push(inArray(s.relationshipBId, [...input.relationshipIds]));
  }
  const candidates = await ctx.tx.select().from(s).where(and(...conditions));
  const ended: Id[] = [];
  const opened: Id[] = [];
  for (const candidate of candidates) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: candidate.relationshipBId, on: input.on });
    const managerPersonId = await personOfRelationship(ctx, manager.relationshipId);
    if (managerPersonId === candidate.personAId) continue;
    const [row] = await ctx.tx.select().from(s).where(and(eq(s.organizationId, ctx.organization.id), eq(s.id, candidate.id))).for('update');
    if (!row || row.state !== 'active') continue;
    await closeSeries(ctx, row, 'reporting_line_changed', input.on, 'The reporting line changed');
    ended.push(row.id);
    if (managerPersonId === null || managerPersonId === row.personBId) continue;
    const successor = await liveSeries(ctx, managerPersonId, row.personBId, 'manager_report') ?? await insertSeries(ctx, {
      personAId: managerPersonId,
      personBId: row.personBId,
      relationshipAId: manager.relationshipId,
      relationshipBId: row.relationshipBId,
      legalEntityId: row.legalEntityId,
      kind: 'manager_report',
      cadence: row.cadence,
      active: true,
      startedOn: input.on,
      predecessorId: row.id,
    }, 'The reporting line changed');
    opened.push(successor.id);
    await ctx.tx.update(s).set({ successorId: successor.id }).where(eq(s.id, row.id));
    const items = await ctx.tx.select().from(performanceActionItem)
      .where(and(eq(performanceActionItem.organizationId, ctx.organization.id), eq(performanceActionItem.seriesId, row.id)));
    const carried = itemsToCarry(items, row.personBId);
    if (carried.length > 0) {
      await ctx.tx.update(performanceActionItem)
        .set({ seriesId: successor.id, carriedFromId: row.id, updatedAt: ctx.clock.now() })
        .where(and(eq(performanceActionItem.organizationId, ctx.organization.id), inArray(performanceActionItem.id, carried.map(item => item.id))));
    }
    await recordAuditEvent(ctx, {
      action: 'performance.series.carried_over',
      subject: seriesSubject(row),
      reason: 'The reporting line changed',
      changes: [
        { table: s, id: row.id, fields: [{ column: s.successorId, to: successor.id }] },
        ...carried.map(item => ({ table: performanceActionItem, id: item.id, fields: [{ column: performanceActionItem.seriesId, from: row.id, to: successor.id }] })),
      ],
    });
  }
  return { ended, opened };
}

export interface OpenMentorSeriesInput {
  readonly mentorPersonId: Id;
  readonly menteePersonId: Id;
  /** `learning`'s reference of the Mentoring Relationship (or its programme). */
  readonly programmeRef: string;
  readonly cadence?: Cadence | null;
}

/**
 * The port `learning.mentoringSeries` uses: opens the active `mentor` series of a pair when their
 * Mentoring Relationship becomes active, inside `learning`'s command (which authorised it and
 * records its own audit event). Idempotent: a live series of the pair is returned (and activated if
 * it was only proposed).
 */
export async function openMentorSeries(ctx: CommandContext, input: OpenMentorSeriesInput): Promise<{ readonly seriesId: Id }> {
  if (input.mentorPersonId === input.menteePersonId) throw refuse('invalid_input', 'meetings.series_with_oneself', ['menteePersonId']);
  const programmeRef = textOf(input.programmeRef, 'programmeRef', ITEM_LIMIT, { required: true })!;
  const live = await liveSeries(ctx, input.mentorPersonId, input.menteePersonId, 'mentor');
  if (live) {
    if (live.state === 'proposed') {
      await ctx.tx.update(s).set({ state: 'active', programmeRef, startedOn: meetingsToday(ctx), updatedAt: ctx.clock.now(), version: live.version + 1 }).where(eq(s.id, live.id));
      await recordAuditEvent(ctx, {
        action: 'performance.series.accepted',
        subject: seriesSubject(live),
        reason: 'The Mentoring Relationship became active',
        changes: [{ table: s, id: live.id, fields: [{ column: s.state, from: 'proposed', to: 'active' }, s.programmeRef] }],
      });
    }
    return { seriesId: live.id };
  }
  const on = meetingsToday(ctx);
  const [mentee] = await people(ctx).relationshipsOf(ctx, { personId: input.menteePersonId, on });
  if (!mentee) throw refuse('invalid_input', 'meetings.relationship_not_in_force', ['menteePersonId']);
  const [mentor] = await people(ctx).relationshipsOf(ctx, { personId: input.mentorPersonId, on });
  const row = await insertSeries(ctx, {
    personAId: input.mentorPersonId,
    personBId: input.menteePersonId,
    relationshipAId: mentor?.relationshipId ?? null,
    relationshipBId: mentee.relationshipId,
    legalEntityId: mentee.legalEntityId,
    kind: 'mentor',
    cadence: cadenceOf(input.cadence ?? 'monthly'),
    active: startsActive('mentor', 'mentoring_port'),
    startedOn: on,
    programmeRef,
  }, 'The Mentoring Relationship became active');
  return { seriesId: row.id };
}

/**
 * The port's other half: ends a `mentor` series when its Mentoring Relationship closes, inside
 * `learning`'s command. Idempotent: an ended series is left as it is.
 */
export async function endMentorSeries(ctx: CommandContext, input: { seriesId: Id; reason: string }): Promise<{ readonly seriesId: Id; readonly ended: boolean }> {
  const why = textOf(input.reason, 'reason', ITEM_LIMIT, { required: true })!;
  const [row] = await ctx.tx.select().from(s)
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.id, input.seriesId), eq(s.kind, 'mentor')))
    .for('update');
  if (!row) throw notFound('performance_series');
  if (row.state === 'ended') return { seriesId: row.id, ended: false };
  await closeSeries(ctx, row, 'mentoring_closed', meetingsToday(ctx), why);
  return { seriesId: row.id, ended: true };
}
