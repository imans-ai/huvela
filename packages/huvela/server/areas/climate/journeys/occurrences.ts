import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type MergeRepoint, relationshipFacts } from '../../../kernel/people-port';
import { admitRespondent } from '../../../kernel/questionnaire';
import { schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate } from '../../../kernel/time';
import { skippedByFatigue } from '../rounds/domain/rules';
import { recentInvitations } from '../rounds/opening';
import { climateRound, climateRoundAudience, climateSeries } from '../rounds/schema';
import { CLIMATE_MANAGE, CLIMATE_VIEW, actorLabel, climateToday, notFound, refuse, requirePermission } from '../surveys/kinds';
import { findSurvey } from '../surveys/surveys';
import { roundKind, seriesKind } from '../rounds/kinds';
import { climateJourneyOccurrence as occurrences, climateJourneySeries } from './schema';
import { availableJourneyTriggers, journeyAdmit, journeyOccurrenceKind, triggerOf } from './triggers';
import { journeyWindow, midnight, windowOf } from './windows';

type Occurrence = typeof occurrences.$inferSelect;
const waiting = ['scheduled', 'unreachable'] as const;

export const journeyTriggers = defineQuery('climate.journeyTriggers', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CLIMATE_VIEW);
  return availableJourneyTriggers();
});

export const saveJourneySeries = defineCommand('climate.saveJourneySeries', async (ctx, input: { surveyId: Id; triggerKey: string; seriesId?: Id }) => {
  requirePermission(ctx, CLIMATE_MANAGE);
  triggerOf(input.triggerKey);
  const survey = await findSurvey(ctx, input.surveyId);
  if (survey.state !== 'published' || survey.kind !== 'journey') throw refuse('invalid_input', 'journey_survey_required', ['surveyId']);
  if (input.seriesId) {
    const [series] = await ctx.tx.select().from(climateSeries).where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, input.seriesId))).for('update');
    if (!series || series.surveyId !== survey.id || series.kind !== 'journey') throw notFound('climate_series');
    ctx.expectVersion(series.version);
    const [config] = await ctx.tx.select().from(climateJourneySeries).where(and(eq(climateJourneySeries.organizationId, ctx.organization.id), eq(climateJourneySeries.seriesId, series.id)));
    if (config?.triggerKey !== input.triggerKey) throw refuse('invalid_input', 'journey_trigger_locked', ['triggerKey']);
    await ctx.tx.update(climateSeries).set({ state: 'active', version: series.version + 1, savedAt: ctx.clock.now(), savedBy: actorLabel(ctx) }).where(eq(climateSeries.id, series.id));
    await recordAuditEvent(ctx, { action: 'climate.journey_series.resumed', subject: { kind: seriesKind, id: series.id },
      changes: [{ table: climateSeries, id: series.id, fields: [{ column: climateSeries.state, from: series.state, to: 'active' }] }] });
    return { id: series.id, surveyId: survey.id, triggerKey: input.triggerKey, version: series.version + 1 };
  }
  const [series] = await ctx.tx.insert(climateSeries).values({
    organizationId: ctx.organization.id, kind: 'journey', surveyId: survey.id, savedAt: ctx.clock.now(), savedBy: actorLabel(ctx),
  }).returning();
  const [row] = await ctx.tx.insert(climateJourneySeries).values({ organizationId: ctx.organization.id, seriesId: series!.id, triggerKey: input.triggerKey }).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.journey_series.created', subject: { kind: seriesKind, id: series!.id },
    changes: [{ table: climateSeries, id: series!.id, fields: [climateSeries.kind] }, { table: climateJourneySeries, id: row!.id, fields: [climateJourneySeries.triggerKey] }],
  });
  return { id: series!.id, surveyId: survey.id, triggerKey: input.triggerKey, version: series!.version };
});

export const journeySeriesOfSurvey = defineQuery('climate.journeySeriesOfSurvey', async (ctx, input: { surveyId: Id }) => {
  requirePermission(ctx, CLIMATE_VIEW);
  const rows = await ctx.tx.select({ id: climateSeries.id, state: climateSeries.state, version: climateSeries.version, triggerKey: climateJourneySeries.triggerKey })
    .from(climateJourneySeries)
    .innerJoin(climateSeries, and(eq(climateSeries.organizationId, climateJourneySeries.organizationId), eq(climateSeries.id, climateJourneySeries.seriesId)))
    .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.surveyId, input.surveyId)));
  return rows.map(row => ({ ...row, labelKey: availableJourneyTriggers().find(trigger => trigger.key === row.triggerKey)?.labelKey ?? null }));
});

/** Links only: the existing Climate results operation decides what the viewer can read. */
export const journeyReleaseLinks = defineQuery('climate.journeyReleaseLinks', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CLIMATE_VIEW);
  return ctx.tx.select({ roundId: climateRound.id, closesAt: climateRound.closesAt, triggerKey: climateJourneySeries.triggerKey })
    .from(climateRound)
    .innerJoin(climateJourneySeries, and(eq(climateRound.organizationId, climateJourneySeries.organizationId), eq(climateRound.seriesId, climateJourneySeries.seriesId)))
    .where(and(eq(climateRound.organizationId, ctx.organization.id), inArray(climateRound.state, ['released', 'insufficient']),
      inArray(climateJourneySeries.triggerKey, ['people.hired', 'journeys.exit'])))
    .orderBy(desc(climateRound.closesAt), desc(climateRound.id)).limit(6);
});

interface OccurrenceInput {
  readonly triggerKey: string;
  readonly occurrenceKey: string;
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly anchorDate: LocalDate;
}

const subjectOf = (row: Occurrence) => ({ kind: journeyOccurrenceKind, id: row.id, personId: row.personId });

async function scheduleAdmission(ctx: CommandContext, row: Occurrence, on: LocalDate, phase: 'admit' | 'expire') {
  await schedule(ctx, journeyAdmit, { subject: subjectOf(row), key: `${phase}:${row.id}`, due: midnight(on), payload: { occurrenceId: row.id } });
}

export const recordJourneyOccurrence = defineCommand('climate.recordJourneyOccurrence', async (ctx, input: OccurrenceInput): Promise<readonly Id[]> => {
  if (ctx.actor.kind === 'user') requirePermission(ctx, CLIMATE_MANAGE);
  const trigger = triggerOf(input.triggerKey);
  if (!input.occurrenceKey.trim() || input.occurrenceKey.length > 200) throw refuse('invalid_input', 'journey_occurrence_key', ['occurrenceKey']);
  const organizationId = ctx.organization.id;
  const series = await ctx.tx.select({ id: climateSeries.id }).from(climateSeries)
    .innerJoin(climateJourneySeries, and(eq(climateSeries.organizationId, climateJourneySeries.organizationId), eq(climateSeries.id, climateJourneySeries.seriesId)))
    .where(and(eq(climateSeries.organizationId, organizationId), eq(climateSeries.state, 'active'), eq(climateJourneySeries.triggerKey, trigger.key)))
    .orderBy(asc(climateSeries.id));
  const ids: Id[] = [];
  const inserted: Occurrence[] = [];
  for (const { id: seriesId } of series) {
    for (const milestone of trigger.milestones) {
      const dueOn = LocalDate.addDays(input.anchorDate, milestone.delayDays);
      const [created] = await ctx.tx.insert(occurrences).values({
        organizationId, seriesId, occurrenceKey: input.occurrenceKey, milestone: milestone.key, personId: input.personId, relationshipId: input.relationshipId, dueOn,
      }).onConflictDoNothing({ target: [occurrences.organizationId, occurrences.seriesId, occurrences.occurrenceKey, occurrences.milestone] }).returning();
      if (created) {
        const bounds = windowOf(dueOn);
        await scheduleAdmission(ctx, created, LocalDate.max(dueOn, bounds.startsOn), 'admit');
        ids.push(created.id);
        inserted.push(created);
      }
      else {
        const [existing] = await ctx.tx.select().from(occurrences).where(and(eq(occurrences.organizationId, organizationId), eq(occurrences.seriesId, seriesId),
          eq(occurrences.occurrenceKey, input.occurrenceKey), eq(occurrences.milestone, milestone.key)));
        ids.push(existing!.id);
      }
    }
  }
  await recordAuditEvent(ctx, {
    action: 'climate.journey_occurrence.recorded', subject: inserted[0] ? subjectOf(inserted[0]) : { kind: journeyOccurrenceKind, id: ids[0] ?? input.relationshipId },
    changes: inserted.map(row => ({ table: occurrences, id: row.id, fields: [occurrences.state] })),
  });
  return ids;
});

async function setState(ctx: CommandContext, row: Occurrence, state: Occurrence['state'], roundId = row.roundId) {
  if (state === row.state && roundId === row.roundId) return;
  await ctx.tx.update(occurrences).set({ state, roundId }).where(eq(occurrences.id, row.id));
  await recordAuditEvent(ctx, {
    action: `climate.journey_occurrence.${state}`, subject: subjectOf(row),
    changes: [{ table: occurrences, id: row.id, fields: [{ column: occurrences.state, from: row.state, to: state }] }],
  });
}

export async function admitJourney(ctx: CommandContext, occurrenceId: Id, demoUserId?: string): Promise<void> {
  const organizationId = ctx.organization.id;
  const [row] = await ctx.tx.select().from(occurrences)
    .where(and(eq(occurrences.organizationId, organizationId), eq(occurrences.id, occurrenceId))).for('update');
  if (!row || (row.state !== 'scheduled' && row.state !== 'unreachable')) return;
  const bounds = windowOf(row.dueOn);
  const today = climateToday(ctx);
  if (today < LocalDate.max(row.dueOn, bounds.startsOn)) return;
  const [series] = await ctx.tx.select().from(climateSeries)
    .where(and(eq(climateSeries.organizationId, organizationId), eq(climateSeries.id, row.seriesId))).for('update');
  if (!series || series.state !== 'active' || (await findSurvey(ctx, series.surveyId)).state !== 'published') return setState(ctx, row, 'ineligible');
  const [config] = await ctx.tx.select().from(climateJourneySeries).where(and(eq(climateJourneySeries.organizationId, organizationId), eq(climateJourneySeries.seriesId, series.id)));
  const trigger = triggerOf(config!.triggerKey);
  const deadline = LocalDate.addDays(row.dueOn, trigger.maxLatenessDays + 1);
  if (today >= deadline) return setState(ctx, row, 'expired');
  const eligibilityDate = trigger.exit ? LocalDate.addDays(row.dueOn, -1) : today;
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [row.relationshipId], on: eligibilityDate });
  if (!facts || facts.personId !== row.personId || !['employee', 'intern', 'officer'].includes(facts.kind)) return setState(ctx, row, 'ineligible');
  const round = await journeyWindow(ctx, series, bounds);
  if (!round || round.state !== 'open' || !round.collectionId || Instant.compare(ctx.clock.now(), round.closesAt) >= 0) return setState(ctx, row, 'expired');
  const [existing] = await ctx.tx.select().from(climateRoundAudience).where(and(eq(climateRoundAudience.organizationId, organizationId),
    eq(climateRoundAudience.roundId, round.id), eq(climateRoundAudience.personId, row.personId)));
  if (existing && (existing.channel === 'user' || existing.reason === 'fatigue')) return setState(ctx, row, 'coalesced', round.id);
  const userId = demoUserId ?? (await linkedUsersOf(ctx, [row.personId])).get(row.personId);
  const skipped = userId && !trigger.exit && skippedByFatigue('journey', (await recentInvitations(ctx, [row.personId], round.id)).get(row.personId) ?? 0);
  const admission = userId && !skipped ? await admitRespondent(ctx, { collectionId: round.collectionId, respondent: { personId: row.personId, userId }, group: {} }) : null;
  const values = {
    relationshipId: row.relationshipId, channel: admission ? 'user' as const : 'none' as const,
    reason: admission ? null : skipped ? 'fatigue' as const : 'no_user' as const, admissionId: admission?.id ?? null,
    invitedAt: admission ? ctx.clock.now() : null,
  };
  const [cohort] = existing
    ? await ctx.tx.update(climateRoundAudience).set(values).where(eq(climateRoundAudience.id, existing.id)).returning()
    : await ctx.tx.insert(climateRoundAudience).values({ ...values, organizationId, roundId: round.id, personId: row.personId }).returning();
  await ctx.tx.update(climateRound).set({ inScope: (round.inScope ?? 0) + (existing ? 0 : 1), reachable: (round.reachable ?? 0) + (admission ? 1 : 0) }).where(eq(climateRound.id, round.id));
  await recordAuditEvent(ctx, {
    action: 'climate.journey_window.coverage_recorded', subject: { kind: roundKind, id: round.id },
    changes: [{ table: climateRoundAudience, id: cohort!.id, fields: [climateRoundAudience.channel] }, { table: climateRound, id: round.id, fields: [climateRound.inScope, climateRound.reachable] }],
  });
  await setState(ctx, row, admission ? 'admitted' : skipped ? 'skipped_cap' : 'unreachable', round.id);
  if (!admission && !skipped) await scheduleAdmission(ctx, row, deadline, 'expire');
}

export async function cancelJourneyOccurrences(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const rows = await ctx.tx.select().from(occurrences).where(and(eq(occurrences.organizationId, ctx.organization.id),
    eq(occurrences.relationshipId, relationshipId), inArray(occurrences.state, [...waiting]))).orderBy(occurrences.id).for('update');
  for (const row of rows) await setState(ctx, row, 'ineligible');
}

export async function retryJourneyOccurrences(ctx: CommandContext, personId: Id): Promise<void> {
  const rows = await ctx.tx.select({ id: occurrences.id }).from(occurrences).where(and(eq(occurrences.organizationId, ctx.organization.id),
    eq(occurrences.personId, personId), eq(occurrences.state, 'unreachable'))).orderBy(occurrences.id);
  for (const row of rows) await admitJourney(ctx, row.id);
}

export const journeyMergeRepoint: MergeRepoint = {
  module: 'climate', moves: [occurrences.personId],
  async repoint(ctx, { from, to }) {
    const rows = await ctx.tx.update(occurrences).set({ personId: to })
      .where(and(eq(occurrences.organizationId, ctx.organization.id), eq(occurrences.personId, from))).returning();
    for (const row of rows) await recordAuditEvent(ctx, {
      action: 'climate.journey_occurrence.repointed', subject: subjectOf(row),
      changes: [{ table: occurrences, id: row.id, fields: [{ column: occurrences.personId, from, to }] }],
    });
  },
};
