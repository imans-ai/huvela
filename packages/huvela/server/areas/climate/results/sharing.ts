/**
 * Sharing a Round's results in stages: `owners → leadership → managers → everyone`, advanced by
 * hand by the listening owner, dated, audited, never backwards.
 *
 * - A released Round stands at `owners` from its close. `advanceSharing(ctx, { roundId, stage })`
 *   records every stage up to the one asked (send `If-Match` with the sharing version, the number of
 *   stages reached). Refused for a Round that released nothing, or a stage already reached.
 * - Each stage reached delivers the Drop Signals to whoever it lets read their cells, once per
 *   reader; reaching `everyone` tells the Round's audience.
 * - The share date promised in the invitation: the day after it, if the Round has not reached
 *   `everyone`, whoever scheduled it is told (due work `climate.shareDateCheck`). HR is not forced.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { CLIMATE_MANAGE, actorLabel, climateToday, refuse, requirePermission } from '../surveys/kinds';
import { roundKind } from '../rounds/kinds';
import { type RoundRow, findRound } from '../rounds/rounds';
import { climateRoundAudience } from '../rounds/schema';
import { SHARING_STAGES, type SharingStage, stagesBetween } from './domain/compare';
import { resultsSharedType, shareDateCheckWork, shareDateMissedType } from './kinds';
import { lensOf, teamSharingOpen } from './lens';
import { hasRelease, loadRelease } from './release';
import { type RecordedStage, climateResultStage } from './schema';
import { deliverDependentSignals, deliverSignals, surveyTitle } from './signals';

export interface StageEntry {
  readonly stage: SharingStage;
  /** When it was reached: the close for `owners`; `null` while not reached. */
  readonly at: Instant | null;
}

export interface Sharing {
  readonly stage: SharingStage;
  readonly history: readonly StageEntry[];
  /** The number of stages reached: what `If-Match` carries for `advanceSharing`. */
  readonly version: number;
  readonly shareOn: LocalDate;
  /** The promised date passed and the Round has not reached `everyone`. */
  readonly late: boolean;
}

/** Where a released Round's sharing stands. */
export async function sharingOf(ctx: OperationContext, round: RoundRow): Promise<Sharing> {
  const rows = await ctx.tx.select().from(climateResultStage)
    .where(and(eq(climateResultStage.organizationId, ctx.organization.id), eq(climateResultStage.roundId, round.id)))
    .orderBy(asc(climateResultStage.advancedAt));
  const at = new Map<SharingStage, Instant>(rows.map(row => [row.stage, row.advancedAt]));
  const stage = [...SHARING_STAGES].reverse().find(entry => at.has(entry)) ?? 'owners';
  return {
    stage,
    history: SHARING_STAGES.map(entry => ({ stage: entry, at: entry === 'owners' ? round.closedAt : at.get(entry) ?? null })),
    version: SHARING_STAGES.indexOf(stage) + 1,
    shareOn: round.shareOn,
    late: stage !== 'everyone' && LocalDate.compare(climateToday(ctx), round.shareOn) > 0,
  };
}

export interface AdvanceSharingInput {
  readonly roundId: Id;
  readonly stage: SharingStage;
}

export interface SharingSaved {
  readonly roundId: Id;
  readonly stage: SharingStage;
  readonly version: number;
}

/** The Persons of a Round's audience who still have a relationship in force today. */
async function activeAudience(ctx: OperationContext, round: RoundRow): Promise<Id[]> {
  const rows = await ctx.tx.select({ personId: climateRoundAudience.personId }).from(climateRoundAudience)
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, round.id)));
  const today = climateToday(ctx);
  const active: Id[] = [];
  for (const { personId } of rows) {
    if ((await people(ctx).relationshipsOf(ctx, { personId, on: today })).length > 0) active.push(personId);
  }
  return active.sort();
}

/** Records the stages up to `target` now, delivering what each one opens. Internal: the command and the demo run it. */
export async function shareUpTo(ctx: CommandContext, round: RoundRow, target: SharingStage): Promise<Sharing> {
  const current = await sharingOf(ctx, round);
  const added = stagesBetween(current.stage, target) as RecordedStage[];
  if (added.length === 0) throw refuse('domain_rule_violated', 'stage_reached', ['stage'], { stage: current.stage });
  const now = ctx.clock.now();
  const inserted = await ctx.tx.insert(climateResultStage).values(added.map(stage => ({
    organizationId: ctx.organization.id,
    roundId: round.id,
    stage,
    advancedAt: now,
    advancedBy: actorLabel(ctx),
  }))).returning({ id: climateResultStage.id, stage: climateResultStage.stage });
  const subject = { kind: roundKind, id: round.id };
  await recordAuditEvent(ctx, {
    action: 'climate.results.shared',
    subject,
    changes: inserted.map(row => ({ table: climateResultStage, id: row.id, fields: [{ column: climateResultStage.stage, to: row.stage }] })),
  });
  await deliverSignals(ctx, round, target);
  await deliverDependentSignals(ctx, round.id);
  if (target === 'everyone') {
    const audience = await activeAudience(ctx, round);
    if (audience.length > 0) {
      await emit(ctx, {
        type: resultsSharedType,
        recipients: audience.map(personId => ({ personId })),
        subject,
        params: { survey: await surveyTitle(ctx, round) },
        key: `climate.results_shared:${round.id}`,
      });
    }
  }
  return sharingOf(ctx, round);
}

export const advanceSharing = defineCommand('climate.advanceSharing', async (ctx, input: AdvanceSharingInput): Promise<SharingSaved> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  if (!(SHARING_STAGES as readonly string[]).includes(input.stage)) throw refuse('invalid_input', 'stage_unknown', ['stage']);
  const round = await findRound(ctx, input.roundId, { lock: true });
  if (!hasRelease(round) || round.state !== 'released') throw refuse('domain_rule_violated', 'round_not_released');
  if (!(await lensOf(ctx, await loadRelease(ctx, round), 'owners')).paths.includes('owner')) {
    throw new HuvelaError('no_access', {
      i18nKey: 'huvela.climate.errors.results_not_readable',
      details: { rule: 'results_not_readable' },
    });
  }
  ctx.expectVersion((await sharingOf(ctx, round)).version);
  const sharing = await shareUpTo(ctx, round, input.stage);
  return { roundId: round.id, stage: sharing.stage, version: sharing.version };
});

/** Schedules the share-date check of a Round just released: the day after its promised date. */
export async function scheduleShareDateCheck(ctx: CommandContext, round: RoundRow): Promise<void> {
  await schedule(ctx, shareDateCheckWork, {
    subject: { kind: roundKind, id: round.id },
    key: `share-date:${round.id}`,
    due: Instant.startOfDay(LocalDate.addDays(round.shareOn, 1), TimeZone.utc),
    payload: { roundId: round.id },
  });
}

/** Due work: the promised date passed; tells whoever scheduled the Round if it has not reached `everyone`. */
export async function onShareDateDue(ctx: CommandContext, roundId: Id): Promise<void> {
  const round = await findRound(ctx, roundId, { lock: true }).catch(() => null);
  if (!round || round.state !== 'released') return;
  const sharing = await sharingOf(ctx, round);
  if (teamSharingOpen(ctx, round, sharing.stage)) {
    await deliverSignals(ctx, round, sharing.stage);
    await deliverDependentSignals(ctx, round.id);
  }
  if (!sharing.late) return;
  await emit(ctx, {
    type: shareDateMissedType,
    recipients: [{ userId: round.scheduledBy }],
    subject: { kind: roundKind, id: round.id },
    params: { survey: await surveyTitle(ctx, round), promisedOn: round.shareOn },
    key: `climate.share_date_missed:${round.id}`,
  });
}
