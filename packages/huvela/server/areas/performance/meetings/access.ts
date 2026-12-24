/**
 * Who reaches a 1:1 Series, and in which role (ADR 0104). Internal to the
 * group: the group never decides access itself; it asks the access module which series the actor
 * reaches, then projects by the actor's place in the series.
 *
 * - A series is about its counterpart (`person_b`, their relationship and Legal Entity). Under
 *   `huvela.performance.participate` the self rule reaches it for `person_b`, the reporting-line rule
 *   for every manager above `person_b` (with `performance` released), and the Involvement Rule
 *   `performance.series_participant` for both participants: always for `person_b`, and for
 *   `person_a` until 30 days after a series ended on a change of reporting line.
 * - `huvela.performance.view` reaches it for HR through a Grant over `person_b`.
 * - The role is read from the series: `participant` (either Person, while the series is theirs),
 *   `former_participant` (the outgoing manager after a change of reporting line: their own Author
 *   Notes and the handover note, no shared history), `observer` (a manager above, HR: dates, states
 *   and cadence, never content). Anyone else gets `not_found`.
 * - Writes go through `reachForWrite`: the actor must reach the series as a participant (the access
 *   module decides the reach and logs it), and the row is then locked.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, sql } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { type SeriesRow, notFound, refuse, seriesKind } from './common';
import { AUTHOR_NOTES_GRACE_DAYS } from './domain/series';
import { performanceOneOnOneSeries } from './schema';

export type SeriesRole = 'participant' | 'former_participant' | 'observer';

export interface ReachedSeries {
  readonly row: SeriesRow;
  readonly role: SeriesRole;
  /** The actor's Person, when linked. */
  readonly actorPersonId: Id | null;
  /** Which side of the series the actor is on, for a participant. */
  readonly side: 'a' | 'b' | null;
}

/**
 * The memberships of the Involvement Rule `performance.series_participant`: every series the actor
 * is in, with no end for the counterpart and, for the one who started a series that ended on a
 * change of reporting line, the first day after their 30 days.
 */
export function seriesParticipantMembers(ctx: OperationContext, actorPersonId: Id): SQL {
  const s = performanceOneOnOneSeries;
  return sql`select ${s.id}, 'participant', null::date,
      case
        when ${s.personAId} = ${actorPersonId} and ${s.state} = 'ended' and ${s.endReason} = 'reporting_line_changed' then ${s.endedOn} + ${AUTHOR_NOTES_GRACE_DAYS}::int
        else null::date
      end
    from ${s}
    where ${s.organizationId} = ${ctx.organization.id} and (${s.personAId} = ${actorPersonId} or ${s.personBId} = ${actorPersonId})`;
}

const subject = {
  person: performanceOneOnOneSeries.personBId,
  relationship: performanceOneOnOneSeries.relationshipBId,
  legalEntity: performanceOneOnOneSeries.legalEntityId,
  record: performanceOneOnOneSeries.id,
};

/** The series rows a capability reaches with `performance`, under an extra condition. */
export async function seriesUnder(ctx: OperationContext, capability: PermissionCode, condition: SQL | undefined): Promise<SeriesRow[]> {
  if (!ctx.can(capability)) return [];
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: seriesKind,
    subject,
    tables: [performanceOneOnOneSeries],
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceOneOnOneSeries, ...select }).from(performanceOneOnOneSeries)
        .where(and(eq(performanceOneOnOneSeries.organizationId, ctx.organization.id), condition, where));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
    fields: { row: ['performance'] },
  });
  return rows.flatMap(entry => (entry.row ? [entry.row] : []));
}

/** The actor's role on a series they reach. */
export function roleOn(row: SeriesRow, actorPersonId: Id | null): { role: SeriesRole; side: 'a' | 'b' | null } {
  if (actorPersonId !== null && row.personBId === actorPersonId) return { role: 'participant', side: 'b' };
  if (actorPersonId !== null && row.personAId === actorPersonId) {
    const outgoing = row.state === 'ended' && row.endReason === 'reporting_line_changed';
    return { role: outgoing ? 'former_participant' : 'participant', side: 'a' };
  }
  return { role: 'observer', side: null };
}

/**
 * One series and the actor's role on it: first as one of its Persons or a manager above
 * (`participate`), then as HR (`view`); `not_found` for a series no rule reaches.
 */
export async function reachSeries(ctx: OperationContext, seriesId: Id): Promise<ReachedSeries> {
  const actorPersonId = await linkedPersonOf(ctx);
  const byId = eq(performanceOneOnOneSeries.id, seriesId);
  const [participating] = await seriesUnder(ctx, PERFORMANCE_PARTICIPATE, byId);
  const row = participating ?? (await seriesUnder(ctx, PERFORMANCE_VIEW, byId))[0];
  if (!row) throw notFound('performance_series');
  const { role, side } = participating ? roleOn(participating, actorPersonId) : { role: 'observer' as const, side: null };
  return { row, role, actorPersonId, side };
}

/**
 * The series a participant writes about, locked: the actor must reach it as one of its two Persons,
 * in a role `roles` allows (default `participant`), and the series in a state `states` allows (default `active`).
 */
export async function reachForWrite(ctx: CommandContext, seriesId: Id, options: { roles?: readonly SeriesRole[]; states?: readonly SeriesRow['state'][] } = {}): Promise<ReachedSeries & { actorPersonId: Id; side: 'a' | 'b' }> {
  const reached = await reachSeries(ctx, seriesId);
  const roles = options.roles ?? ['participant'];
  if (!roles.includes(reached.role) || reached.actorPersonId === null || reached.side === null) {
    if (reached.role === 'observer') throw refuse('no_access', 'meetings.participants_only');
    throw refuse('domain_rule_violated', 'meetings.series_ended');
  }
  const [row] = await ctx.tx.select().from(performanceOneOnOneSeries)
    .where(and(eq(performanceOneOnOneSeries.organizationId, ctx.organization.id), eq(performanceOneOnOneSeries.id, seriesId)))
    .for('update');
  if (!row) throw notFound('performance_series');
  const states = options.states ?? ['active'];
  if (!states.includes(row.state)) throw refuse('domain_rule_violated', row.state === 'ended' ? 'meetings.series_ended' : 'meetings.series_not_active');
  return { row, role: reached.role, actorPersonId: reached.actorPersonId, side: reached.side };
}
