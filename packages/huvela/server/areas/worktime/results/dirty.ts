/**
 * Dirty marks (ADR 0042): a durable "recompute this relationship over this range", written in the
 * transaction of whatever changed an input (a punch, an attribution, a Movement, an Organization
 * calendar day, a Rule Parameter's source), and drained by the `worktime.recompute` due work per
 * Legal Entity.
 *
 * The range is the dependency window: the changed days, the day before and after (rest between
 * shifts, night extension) and the whole legal weeks around them (weekly overtime and rest). An
 * open-ended change (an Arrangement from a date) stops at tomorrow: nothing is computed for the
 * future. Repeated marks coalesce when the job drains them. A change shared by many relationships
 * (a calendar day, a Company Policy) dirties only the days that have a stored result a closing has
 * not pinned: days without a stored result are computed when they are read.
 */
import { and, eq, gte, isNull, lte, max, min, or } from 'drizzle-orm';
import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { type Id, newId, subjectKinds } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { defineWorkKind, schedule as scheduleWork } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { worktimeDayResult, worktimeDirtyMark } from './schema';

/** The recompute due work: one per Legal Entity, moved forward by each new mark. */
export const recomputeWork = defineWorkKind('worktime.recompute', z.object({ legalEntityId: z.string() }));

/** Why a range is dirty, kept on the mark for support. */
export const DIRTY_CAUSES = ['punch', 'attribution', 'treatment', 'declared_time', 'arrangement', 'roster', 'absence', 'calendar', 'rules', 'movement', 'overtime', 'manual'] as const;
export type DirtyCause = (typeof DIRTY_CAUSES)[number];

/** How long a recompute waits after a mark, so that a burst of punches is drained in one run. */
const DEBOUNCE_SECONDS = 60;

/** Monday-to-Sunday weeks unless the pack says otherwise; the window widens to the week either side of the change. */
export function dependencyWindow(from: LocalDate, to: LocalDate, weekStartsOn = 1): { from: LocalDate; to: LocalDate } {
  const start = LocalDate.addDays(from, -1);
  const end = LocalDate.addDays(to, 1);
  const back = (LocalDate.dayOfWeek(start) - weekStartsOn + 7) % 7;
  const forward = (weekStartsOn + 6 - LocalDate.dayOfWeek(end) + 7) % 7;
  return { from: LocalDate.addDays(start, -back), to: LocalDate.addDays(end, forward) };
}

const subjectOf = (legalEntityId: Id) => ({ kind: subjectKinds.parse('legal_entity'), id: legalEntityId });

/**
 * Schedules the Legal Entity's recompute at the first whole minute after the debounce. The key names
 * that minute: marks of the same minute share one run (work that already ran is never run again), and
 * each run drains every mark of the Legal Entity.
 */
export async function scheduleRecompute(ctx: CommandContext, legalEntityId: Id, debounceSeconds = DEBOUNCE_SECONDS): Promise<void> {
  const minute = 60_000;
  const due = Instant.fromEpochMilliseconds(Math.ceil(Instant.toEpochMilliseconds(Instant.plus(ctx.clock.now(), Duration.seconds(debounceSeconds))) / minute) * minute);
  await scheduleWork(ctx, recomputeWork, {
    subject: subjectOf(legalEntityId),
    key: `recompute:${legalEntityId}:${due}`,
    due,
    payload: { legalEntityId },
  });
}

/**
 * Marks a relationship's days dirty and schedules the recompute of its Legal Entity. Inside a
 * command; a no-op for a relationship the people port does not know, or a range wholly in the future.
 */
export async function markDirty(ctx: CommandContext, input: { relationshipId: Id; legalEntityId?: Id | null; from: LocalDate; to?: LocalDate | null; cause: DirtyCause }): Promise<void> {
  const legalEntityId = input.legalEntityId ?? (await people(ctx).employment(ctx, { relationshipId: input.relationshipId }))?.legalEntityId ?? null;
  if (!legalEntityId) return;
  const tomorrow = LocalDate.addDays(today(ctx.clock, TimeZone.utc), 1);
  const to = input.to ? LocalDate.min(input.to, tomorrow) : tomorrow;
  if (LocalDate.compare(input.from, to) > 0) return;
  const window = dependencyWindow(input.from, to);
  await ctx.tx.insert(worktimeDirtyMark).values({
    id: newId(),
    organizationId: ctx.organization.id,
    relationshipId: input.relationshipId,
    legalEntityId,
    dateFrom: window.from,
    dateTo: LocalDate.min(window.to, tomorrow),
    causes: [input.cause],
    markedAt: ctx.clock.now(),
  });
  await scheduleRecompute(ctx, legalEntityId);
}

/**
 * Marks dirty the stored, unpinned days of every relationship a shared change reaches: `subjectId`
 * is a Legal Entity (every relationship with results in it) or a relationship. `to` is the first
 * date the change no longer reaches (`null`: open-ended). Returns how many relationships it marked.
 */
export async function markDirtyFor(ctx: CommandContext, input: { subjectId: Id; from: LocalDate; to: LocalDate | null; cause: DirtyCause }): Promise<number> {
  const last = input.to === null ? null : LocalDate.addDays(input.to, -1);
  if (last !== null && LocalDate.compare(input.from, last) > 0) return 0;
  const rows = await ctx.tx.select({
    relationshipId: worktimeDayResult.relationshipId,
    legalEntityId: worktimeDayResult.legalEntityId,
    from: min(worktimeDayResult.operationalDay),
    to: max(worktimeDayResult.operationalDay),
  }).from(worktimeDayResult).where(and(
    eq(worktimeDayResult.organizationId, ctx.organization.id),
    eq(worktimeDayResult.isCurrent, true),
    isNull(worktimeDayResult.sheetId),
    or(eq(worktimeDayResult.legalEntityId, input.subjectId), eq(worktimeDayResult.relationshipId, input.subjectId)),
    gte(worktimeDayResult.operationalDay, input.from),
    ...(last === null ? [] : [lte(worktimeDayResult.operationalDay, last)]),
  )).groupBy(worktimeDayResult.relationshipId, worktimeDayResult.legalEntityId);
  for (const row of rows) {
    if (row.from === null || row.to === null) continue;
    await markDirty(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, from: row.from, to: row.to, cause: input.cause });
  }
  return rows.length;
}
