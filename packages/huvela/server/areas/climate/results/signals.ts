/**
 * Drop Signals: computed when a Release is stored, against the previous released Round of its
 * Series, for cells shown in both with 10 or more answers and the same composition: eNPS down 15
 * points or more, or a Theme down 10 points or more (`domain/compare.ts`). A suppressed cell sends
 * nothing. Each signal is one in-app notification, worded "a change worth reviewing", with the two
 * values on the results page, delivered when the stage that lets them read its cell is reached,
 * once per reader.
 *
 * One notice per cell and Release; persisted notices omit scores because the notification kernel
 * checks the Host Permission but cannot recheck a structural Grant or unit headship on every read.
 *
 * Both Releases must be available to the recipient. Grant eligibility is based on capability and
 * structural scope, not profile name; the manager path uses today's headship for both cells.
 */
import { and, eq } from 'drizzle-orm';
import { linkedUserOf, structuralGrantHolders } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { CLIMATE_MANAGE, climateToday } from '../surveys/kinds';
import { climateSurveyRevision } from '../surveys/schema';
import { roundKind } from '../rounds/kinds';
import { type RoundRow, findRound } from '../rounds/rounds';
import { type SharingStage, dropsOf } from './domain/compare';
import { CLIMATE_RESULTS_READ, dropSignalTeamType, dropSignalType } from './kinds';
import { anchorOf, cohortOf, grantLens, teamSharingOpen, unitLineOf } from './lens';
import { figuresOf, hasRelease, loadRelease, matchOf, previousRound, releaseOf } from './release';
import { climateDropSignal } from './schema';
import { sharingOf } from './sharing';

export type DropSignalRow = typeof climateDropSignal.$inferSelect;

/** The Survey's title as the Round asked it, in its first locale: what a notification names. */
export async function surveyTitle(ctx: OperationContext, round: RoundRow): Promise<string> {
  const [revision] = await ctx.tx.select({ content: climateSurveyRevision.content }).from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id),
    eq(climateSurveyRevision.surveyId, round.surveyId),
    eq(climateSurveyRevision.number, round.surveyRevision),
  ));
  const content = revision?.content;
  const locale = content?.locales[0];
  const title = (locale ? content?.title[locale] : undefined) ?? Object.values(content?.title ?? {})[0] ?? '';
  return title.trim().slice(0, 200) || '—';
}

/** A Round's Drop Signals, in the order they were computed. */
export async function signalsOf(ctx: OperationContext, roundId: Id): Promise<DropSignalRow[]> {
  return ctx.tx.select().from(climateDropSignal)
    .where(and(eq(climateDropSignal.organizationId, ctx.organization.id), eq(climateDropSignal.roundId, roundId)))
    .orderBy(climateDropSignal.cellKey, climateDropSignal.metric);
}

/**
 * Computes and stores the Drop Signals of a released Round, once: a signal already stored is kept
 * as it is. Returns the signals of the Round. Idempotent, so the release subscriber may run twice.
 */
export async function recordDropSignals(ctx: CommandContext, roundId: Id): Promise<DropSignalRow[]> {
  const round = await findRound(ctx, roundId);
  if (!hasRelease(round) || round.state !== 'released' || round.seriesId === null) return [];
  const previous = await previousRound(ctx, round);
  if (!previous) return [];
  const current = await loadRelease(ctx, round);
  const before = await loadRelease(ctx, previous);
  if (before.outcome !== 'released') return [];
  const shown = (release: typeof current) => release.cells.filter(cell => cell.decision === 'shown');
  const cells = new Map(shown(current).map(cell => [figuresOf(cell, current.groups).match, cell]));
  const drops = dropsOf({
    current: shown(current).map(cell => figuresOf(cell, current.groups)),
    previous: shown(before).map(cell => figuresOf(cell, before.groups)),
    currentThemes: current.themes,
    previousThemes: before.themes,
  });
  const stored = await signalsOf(ctx, round.id);
  const known = new Set(stored.map(row => `${row.cellKey}\u0000${row.metric}`));
  const now = ctx.clock.now();
  const fresh = drops.flatMap((drop) => {
    const cell = cells.get(drop.match);
    if (!cell || known.has(`${cell.key}\u0000${drop.metric}`)) return [];
    return [{
      organizationId: ctx.organization.id,
      roundId: round.id,
      previousRoundId: previous.id,
      view: cell.views[0] ?? 'total',
      cellKey: cell.key,
      match: drop.match,
      group: cell.group,
      metric: drop.metric,
      previousValue: drop.previous,
      currentValue: drop.current,
      computedAt: now,
    }];
  });
  if (fresh.length === 0) return stored;
  const inserted = await ctx.tx.insert(climateDropSignal).values(fresh).returning({ id: climateDropSignal.id });
  await recordAuditEvent(ctx, {
    action: 'climate.drop_signals.recorded',
    subject: { kind: roundKind, id: round.id },
    changes: inserted.map(row => ({ table: climateDropSignal, id: row.id, fields: [climateDropSignal.metric, climateDropSignal.currentValue] })),
  });
  return signalsOf(ctx, round.id);
}

/** The Persons heading today the unit behind a hierarchy cell or a unit above it. */
async function headsOf(ctx: OperationContext, line: readonly Id[]): Promise<Id[]> {
  const today = climateToday(ctx);
  const persons = new Set<Id>();
  for (const unitId of line) {
    const head = await people(ctx).unitHead(ctx, { unitId, on: today });
    if (head === null) continue;
    const employment = await people(ctx).employment(ctx, { relationshipId: head });
    if (employment) persons.add(employment.personId);
  }
  return [...persons].sort();
}

/**
 * Delivers a Round's Drop Signals to the readers the stage it stands at lets read their cells. A
 * reader already told about a signal is not told again (the notification's key).
 */
export async function deliverSignals(ctx: CommandContext, round: RoundRow, stage: SharingStage): Promise<void> {
  const signals = await signalsOf(ctx, round.id);
  const first = signals[0];
  if (!first) return;
  const previous = await releaseOf(ctx, first.previousRoundId);
  if (!previous) return;
  const previousStage = (await sharingOf(ctx, previous.round)).stage;
  const current = await loadRelease(ctx, round);
  const cohort = await cohortOf(ctx, round);
  const previousCohort = await cohortOf(ctx, previous.round);
  const holders = await structuralGrantHolders(ctx, [CLIMATE_RESULTS_READ, CLIMATE_MANAGE]);
  const lenses = [...holders].map(([userId, byCapability]) => ({
    userId,
    now: grantLens(current, stage, cohort, byCapability.get(CLIMATE_RESULTS_READ) ?? [], byCapability.get(CLIMATE_MANAGE) ?? []),
    before: grantLens(previous, previousStage, previousCohort, byCapability.get(CLIMATE_RESULTS_READ) ?? [], byCapability.get(CLIMATE_MANAGE) ?? []),
  }));
  const previousCells = new Map(previous.cells.filter(cell => cell.decision === 'shown').map(cell => [matchOf(cell, previous.groups), cell]));
  const subject = { kind: roundKind, id: round.id };
  for (const signal of new Map(signals.map(row => [row.cellKey, row])).values()) {
    const before = previousCells.get(signal.match);
    if (!before) continue;
    const key = `climate.drop_signal:${round.id}:${signal.cellKey}`;
    const users = new Set(lenses.filter(lens => lens.now.cells.has(signal.cellKey) && lens.before.cells.has(before.key)).map(lens => lens.userId));
    const recipients = [...users].sort().map(userId => ({ userId }));
    if (recipients.length > 0) await emit(ctx, { type: dropSignalType, recipients, subject, params: {}, key, dedupeWith: [dropSignalTeamType.key] });
    if (!teamSharingOpen(ctx, round, stage) || !teamSharingOpen(ctx, previous.round, previousStage)) continue;
    const anchor = anchorOf(signal, current.groups);
    const oldAnchor = anchorOf(before, previous.groups);
    if (anchor === null || oldAnchor === null) continue;
    const heads = await headsOf(ctx, unitLineOf(signal, anchor, round, current.groups, cohort));
    const oldHeads = await headsOf(ctx, unitLineOf(before, oldAnchor, previous.round, previous.groups, previousCohort));
    const team = [];
    for (const personId of heads) {
      if (!oldHeads.includes(personId)) continue;
      const userId = await linkedUserOf(ctx, personId);
      if (userId && !users.has(userId)) team.push({ userId });
    }
    if (team.length > 0) await emit(ctx, { type: dropSignalTeamType, recipients: team, subject, params: {}, key, dedupeWith: [dropSignalType.key] });
  }
}

/** Opening a baseline can also make a newer Round's signals readable. */
export async function deliverDependentSignals(ctx: CommandContext, baselineId: Id): Promise<void> {
  const dependent = await ctx.tx.selectDistinct({ roundId: climateDropSignal.roundId }).from(climateDropSignal).where(and(
    eq(climateDropSignal.organizationId, ctx.organization.id),
    eq(climateDropSignal.previousRoundId, baselineId),
  )).orderBy(climateDropSignal.roundId);
  for (const { roundId } of dependent) {
    const round = await findRound(ctx, roundId, { lock: true });
    await deliverSignals(ctx, round, (await sharingOf(ctx, round)).stage);
  }
}
