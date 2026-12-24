/**
 * Storing computed results and draining dirty marks (ADR 0042).
 *
 * - A Day Result is replaced only when its `inputs_hash` changed, and never once a closing pinned it
 *   (`sheet_id` set): a closed day is never recomputed, its change is a Period Impact (ADR 0044).
 * - Replacing a day voids the Finding Acknowledgements it no longer carries with the same cause
 *   fingerprint (the day's marks changed); the others are kept across the recomputation.
 * - The `worktime.recompute` due work drains the dirty marks of one Legal Entity in batches,
 *   computes each distinct range for all its relationships at once, stores what changed, deletes
 *   the marks it read and, when more are waiting, schedules itself again at once.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { type Id, newId, subjectKinds } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type ComputeResult, type ComputedDay, computeResults } from './compute';
import { scheduleRecompute } from './dirty';
import { worktimeDayResult, worktimeDirtyMark, worktimeFindingAck, worktimePeriodResult } from './schema';

/** The marks one run drains, and the relationships one computation covers. */
const MARKS_PER_RUN = 2000;
const RELATIONSHIPS_PER_BATCH = 100;
/** The days one computation covers: whole weeks, so that a piece starting on a week's first day keeps its weekly results. */
const DAYS_PER_PIECE = 56;

const findingKey = (item: { kind: string; anchor: string; fingerprint: string }) => `${item.kind}\u0000${item.anchor}\u0000${item.fingerprint}`;

/** Voids the acknowledgements of the rewritten days whose finding is gone or has another cause. */
async function voidStaleAcknowledgements(ctx: CommandContext, rewritten: readonly ComputedDay[]): Promise<void> {
  if (rewritten.length === 0) return;
  const ids = [...new Set(rewritten.map(day => day.relationshipId))];
  const acks = await ctx.tx.select({
    id: worktimeFindingAck.id,
    relationshipId: worktimeFindingAck.relationshipId,
    day: worktimeFindingAck.operationalDay,
    kind: worktimeFindingAck.kind,
    anchor: worktimeFindingAck.anchor,
    fingerprint: worktimeFindingAck.fingerprint,
  }).from(worktimeFindingAck).where(and(
    eq(worktimeFindingAck.organizationId, ctx.organization.id),
    inArray(worktimeFindingAck.relationshipId, ids),
    inArray(worktimeFindingAck.operationalDay, [...new Set(rewritten.map(day => day.date))]),
    isNull(worktimeFindingAck.voidedAt),
  ));
  const current = new Map(rewritten.map(day => [`${day.relationshipId}:${day.date}`, new Set(day.content.findings.map(findingKey))]));
  const stale = acks.filter((ack) => {
    const findings = current.get(`${ack.relationshipId}:${ack.day}`);
    return findings !== undefined && !findings.has(findingKey(ack));
  });
  if (stale.length === 0) return;
  await ctx.tx.update(worktimeFindingAck).set({ voidedAt: ctx.clock.now() }).where(and(
    eq(worktimeFindingAck.organizationId, ctx.organization.id),
    inArray(worktimeFindingAck.id, stale.map(ack => ack.id)),
  ));
}

/** Writes the computed rows whose inputs changed; returns how many days and weeks were written. */
export async function storeResults(ctx: CommandContext, result: ComputeResult): Promise<{ days: number; weeks: number }> {
  const ids = [...new Set(result.days.map(day => day.relationshipId))];
  const current = ids.length === 0
    ? []
    : await ctx.tx.select({
        id: worktimeDayResult.id,
        relationshipId: worktimeDayResult.relationshipId,
        operationalDay: worktimeDayResult.operationalDay,
        revision: worktimeDayResult.revision,
        inputsHash: worktimeDayResult.inputsHash,
        sheetId: worktimeDayResult.sheetId,
      }).from(worktimeDayResult).where(and(
        eq(worktimeDayResult.organizationId, ctx.organization.id),
        inArray(worktimeDayResult.relationshipId, ids),
        eq(worktimeDayResult.isCurrent, true),
      ));
  const byKey = new Map(current.map(row => [`${row.relationshipId}:${row.operationalDay}`, row]));
  const now = ctx.clock.now();
  const rewritten: ComputedDay[] = [];
  for (const day of result.days) {
    const existing = byKey.get(`${day.relationshipId}:${day.date}`);
    if (existing?.sheetId) continue;
    if (existing && existing.inputsHash === day.inputsHash) continue;
    const values = {
      content: day.content,
      manifest: day.manifest,
      inputsHash: day.inputsHash,
      completeness: day.content.completeness,
      state: day.content.state,
      blocking: day.blocking,
      attention: day.attention,
      computedAt: now,
    };
    if (existing) {
      await ctx.tx.update(worktimeDayResult).set({ ...values, revision: existing.revision + 1 }).where(and(eq(worktimeDayResult.organizationId, ctx.organization.id), eq(worktimeDayResult.id, existing.id)));
    }
    else {
      await ctx.tx.insert(worktimeDayResult).values({
        id: newId(),
        organizationId: ctx.organization.id,
        relationshipId: day.relationshipId,
        personId: day.personId,
        legalEntityId: day.legalEntityId,
        operationalDay: day.date,
        revision: 1,
        isCurrent: true,
        ...values,
      });
    }
    rewritten.push(day);
  }
  await voidStaleAcknowledgements(ctx, rewritten);

  let weeks = 0;
  const weekIds = [...new Set(result.weeks.map(week => week.relationshipId))];
  const currentWeeks = weekIds.length === 0
    ? []
    : await ctx.tx.select({
        id: worktimePeriodResult.id,
        relationshipId: worktimePeriodResult.relationshipId,
        periodFrom: worktimePeriodResult.periodFrom,
        revision: worktimePeriodResult.revision,
        inputsHash: worktimePeriodResult.inputsHash,
        sheetId: worktimePeriodResult.sheetId,
      }).from(worktimePeriodResult).where(and(
        eq(worktimePeriodResult.organizationId, ctx.organization.id),
        inArray(worktimePeriodResult.relationshipId, weekIds),
        eq(worktimePeriodResult.kind, 'week'),
        eq(worktimePeriodResult.isCurrent, true),
      ));
  const weekByKey = new Map(currentWeeks.map(row => [`${row.relationshipId}:${row.periodFrom}`, row]));
  for (const week of result.weeks) {
    const existing = weekByKey.get(`${week.relationshipId}:${week.from}`);
    if (existing?.sheetId) continue;
    if (existing && existing.inputsHash === week.inputsHash) continue;
    const values = {
      quantities: week.quantities,
      findings: week.findings,
      manifest: week.manifest,
      inputsHash: week.inputsHash,
      blocking: week.blocking,
      attention: week.attention,
      computedAt: now,
    };
    if (existing) {
      await ctx.tx.update(worktimePeriodResult).set({ ...values, revision: existing.revision + 1 }).where(and(eq(worktimePeriodResult.organizationId, ctx.organization.id), eq(worktimePeriodResult.id, existing.id)));
    }
    else {
      await ctx.tx.insert(worktimePeriodResult).values({
        id: newId(),
        organizationId: ctx.organization.id,
        relationshipId: week.relationshipId,
        personId: week.personId,
        legalEntityId: week.legalEntityId,
        kind: 'week',
        periodFrom: week.from,
        periodTo: week.to,
        revision: 1,
        isCurrent: true,
        ...values,
      });
    }
    weeks += 1;
  }
  return { days: rewritten.length, weeks };
}

/**
 * Computes and stores a set of relationships over a range (the recompute job and the demo call it,
 * inside a command), in batches of relationships and in pieces of whole weeks from `from`.
 */
export async function recompute(ctx: CommandContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<{ days: number; weeks: number }> {
  let days = 0;
  let weeks = 0;
  for (let start = input.from; LocalDate.compare(start, input.to) <= 0; start = LocalDate.addDays(start, DAYS_PER_PIECE)) {
    const end = LocalDate.min(input.to, LocalDate.addDays(start, DAYS_PER_PIECE - 1));
    for (let index = 0; index < input.relationshipIds.length; index += RELATIONSHIPS_PER_BATCH) {
      const batch = input.relationshipIds.slice(index, index + RELATIONSHIPS_PER_BATCH);
      const stored = await storeResults(ctx, await computeResults(ctx, { relationshipIds: batch, from: start, to: end }));
      days += stored.days;
      weeks += stored.weeks;
    }
  }
  return { days, weeks };
}

/**
 * The `worktime.recompute` handler: drains one Legal Entity's dirty marks. Relationships whose
 * ranges are the same are computed together; the marks read are deleted; a new mark written while
 * the run computes is left for the next run, which is scheduled at once when marks remain.
 */
export async function drainDirtyMarks(ctx: CommandContext, legalEntityId: Id): Promise<{ relationships: number; days: number }> {
  const marks = await ctx.tx.select().from(worktimeDirtyMark)
    .where(and(eq(worktimeDirtyMark.organizationId, ctx.organization.id), eq(worktimeDirtyMark.legalEntityId, legalEntityId)))
    .orderBy(asc(worktimeDirtyMark.markedAt))
    .limit(MARKS_PER_RUN);
  const subject = { kind: subjectKinds.parse('legal_entity'), id: legalEntityId, legalEntityId };
  if (marks.length === 0) {
    await recordAuditEvent(ctx, { action: 'worktime.results.recomputed', subject, reason: '0 relationships, 0 days' });
    return { relationships: 0, days: 0 };
  }
  const ranges = new Map<Id, { from: LocalDate; to: LocalDate }>();
  for (const mark of marks) {
    const range = ranges.get(mark.relationshipId);
    ranges.set(mark.relationshipId, range
      ? { from: mark.dateFrom < range.from ? mark.dateFrom : range.from, to: mark.dateTo > range.to ? mark.dateTo : range.to }
      : { from: mark.dateFrom, to: mark.dateTo });
  }
  const byRange = new Map<string, { from: LocalDate; to: LocalDate; ids: Id[] }>();
  for (const [id, range] of ranges) {
    const key = `${range.from}:${range.to}`;
    const entry = byRange.get(key) ?? { ...range, ids: [] };
    entry.ids.push(id);
    byRange.set(key, entry);
  }
  let days = 0;
  for (const entry of byRange.values()) days += (await recompute(ctx, { relationshipIds: entry.ids, from: entry.from, to: entry.to })).days;
  await ctx.tx.delete(worktimeDirtyMark).where(and(eq(worktimeDirtyMark.organizationId, ctx.organization.id), inArray(worktimeDirtyMark.id, marks.map(mark => mark.id))));
  await recordAuditEvent(ctx, { action: 'worktime.results.recomputed', subject, reason: `${ranges.size} relationships, ${days} days` });
  if (marks.length === MARKS_PER_RUN) await scheduleRecompute(ctx, legalEntityId, 0);
  return { relationships: ranges.size, days };
}
