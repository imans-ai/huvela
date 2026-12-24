/**
 * Survey Rounds (ADR 0130, ADR 0131 as amended by ADR 0171): one run of a published Survey for an
 * Audience, with one Collection of the `survey` protocol and one Release.
 *
 * - `scheduleRound(ctx, { roundId?, surveyId, identityMode, audience, dimensions, unitLevel?,
 *   opensAt, closesAt, shareOn, seriesId? })` pins the Survey's latest revision, defines the
 *   Audience version the Round stores and schedules its opening and closing. The identity mode is
 *   locked from here: `anonymous` for every kind, `identified` only for a `custom` Survey. While
 *   scheduled it may be changed (send `If-Match`) or cancelled (`cancelRound`).
 * - `openRound(ctx, { roundId })` opens it now (due work opens it at `opensAt`): the cohort and the
 *   coarsened group values are frozen, the Reporting Groups decided, the Release Plan frozen, and
 *   everyone reachable admitted. Refused under N reachable people, or when the audience or a
 *   Reporting Group differs from a recent anonymous Round by fewer than N people.
 * - `closeRound(ctx, { roundId })` closes it at its closing time, never earlier (due work closes it
 *   then): the engine computes the one Release from the sealed buffer and deletes the buffer; the
 *   Round is `released` or `insufficient`. A second close is refused, so there is one Release.
 * - `cancelRound(ctx, { roundId })` before it opens, so before any answer.
 *
 * Hidden: the Audience's evaluation and the choice of relationship, reachability, the fatigue rule,
 * the minimums per dimension, Reporting Group merging, the total-only rule, the guards across
 * Rounds, the Collection and its Admissions, the due work and the events.
 */
import { and, eq } from 'drizzle-orm';
import { type AudienceDefinition, defineAudience, describeAudience, parseAudienceDefinition } from '../../../kernel/audience';
import { linkedPersonOf } from '../../../kernel/access';
import { scheduleCommentDisposal } from '../comments/retention';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { admitRespondent, closeCollection, openCollection, readRelease } from '../../../kernel/questionnaire';
import { cancel, schedule } from '../../../kernel/scheduler';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { canSelectComparison } from '../results/comparison';
import { climateSurveyRevision } from '../surveys/schema';
import { assertEditableSurvey, findSurvey, latestRevision } from '../surveys/surveys';
import { CLIMATE_MANAGE, actorLabel, climateToday, notFound, refuse, requirePermission } from '../surveys/kinds';
import { type GroupDimension, dimensionProblem } from './domain/rules';
import { closeRoundWork, openRoundWork, roundKind, roundOpened, roundReleased } from './kinds';
import { type Reach, decideOpening, linkedReach } from './opening';
import {
  type RoundIdentityMode, type RoundState, climateReportingGroup, climateRound, climateRoundAudience, climateSeries,
} from './schema';

export type RoundRow = typeof climateRound.$inferSelect;

/** The Data Class of a Round's answers and participation. */
const ANSWER_CLASS = 'employment';
/** The deepest unit level a Round may break down at. */
const MAX_UNIT_LEVEL = 10;

export async function findRound(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RoundRow> {
  const query = ctx.tx.select().from(climateRound).where(and(eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('climate_round');
  return row;
}

/** The Series' cadence, when a Round is one of a Series. */
export async function cadenceOf(ctx: OperationContext, seriesId: Id | null): Promise<number | null> {
  if (!seriesId) return null;
  const [series] = await ctx.tx.select({ cadenceDays: climateSeries.cadenceDays }).from(climateSeries)
    .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, seriesId)));
  return series?.cadenceDays ?? null;
}

/** The checked Round settings: dimensions, level, instants and share date. */
export function checkSettings(input: {
  readonly identityMode: RoundIdentityMode;
  readonly dimensions: readonly string[];
  readonly unitLevel: number;
  readonly opensAt?: Instant;
  readonly closesAt?: Instant;
  readonly shareOn?: LocalDate;
}): GroupDimension[] {
  const problem = dimensionProblem(input.dimensions);
  if (problem) throw refuse('invalid_input', problem, ['dimensions']);
  if (input.identityMode === 'identified' && input.dimensions.length > 0) throw refuse('invalid_input', 'identified_no_dimensions', ['dimensions']);
  if (!Number.isInteger(input.unitLevel) || input.unitLevel < 0 || input.unitLevel > MAX_UNIT_LEVEL) throw refuse('invalid_input', 'unit_level', ['unitLevel']);
  if (input.opensAt && input.closesAt && Instant.compare(input.closesAt, input.opensAt) <= 0) throw refuse('invalid_input', 'closes_after_opening', ['closesAt']);
  if (input.closesAt && input.shareOn && input.shareOn < Instant.inZone(input.closesAt, TimeZone.utc).date) throw refuse('invalid_input', 'share_after_close', ['shareOn']);
  return input.dimensions as GroupDimension[];
}

export interface ScheduleRoundInput {
  readonly roundId?: Id | null;
  readonly surveyId: Id;
  readonly identityMode: RoundIdentityMode;
  /** An Audience definition (the `audience` kernel's shape). */
  readonly audience?: unknown;
  readonly dimensions: readonly string[];
  readonly unitLevel?: number | null;
  readonly opensAt: Instant;
  readonly closesAt: Instant;
  readonly shareOn: LocalDate;
  readonly seriesId?: Id | null;
  readonly comparisonRoundId?: Id | null;
  readonly shareReportingGroup?: boolean;
}

export interface RoundSaved {
  readonly id: Id;
  readonly state: RoundState;
  readonly version: number;
}

const openKey = (id: Id) => `open:${id}`;
const closeKey = (id: Id) => `close:${id}`;

export const scheduleRound = defineCommand('climate.scheduleRound', async (ctx, input: ScheduleRoundInput): Promise<RoundSaved> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const unitLevel = input.unitLevel ?? 1;
  const dimensions = checkSettings({ ...input, unitLevel });
  if (input.shareReportingGroup && (input.identityMode !== 'anonymous' || !dimensions.includes('reporting_group'))) {
    throw refuse('invalid_input', 'share_reporting_group_requires_breakdown', ['shareReportingGroup']);
  }
  if (Instant.compare(input.closesAt, ctx.clock.now()) <= 0) throw refuse('invalid_input', 'closes_in_future', ['closesAt']);
  const survey = await findSurvey(ctx, input.surveyId);
  await assertEditableSurvey(ctx, survey.id);
  if (survey.state !== 'published') throw refuse('domain_rule_violated', 'survey_not_published', ['surveyId']);
  if (input.identityMode === 'identified' && survey.kind !== 'custom') throw refuse('domain_rule_violated', 'identified_custom_only', ['identityMode']);
  const revision = await latestRevision(ctx, survey.id);
  if (!revision) throw refuse('domain_rule_violated', 'survey_not_published', ['surveyId']);
  if (input.seriesId) {
    const [series] = await ctx.tx.select().from(climateSeries)
      .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, input.seriesId)));
    if (!series) throw notFound('climate_series');
    if (series.kind !== 'pulse') throw refuse('invalid_input', 'series_kind', ['seriesId']);
    if (series.state !== 'active') throw refuse('domain_rule_violated', 'series_paused', ['seriesId']);
    if (series.surveyId !== survey.id) throw refuse('invalid_input', 'series_other_survey', ['seriesId']);
  }
  const definition = parseAudienceDefinition(input.audience);

  const current = input.roundId ? await findRound(ctx, input.roundId, { lock: true }) : null;
  if (current) {
    ctx.expectVersion(current.version);
    if (current.state !== 'scheduled') throw refuse('domain_rule_violated', 'round_not_scheduled');
    if (current.identityMode !== input.identityMode) throw refuse('domain_rule_violated', 'identity_mode_locked', ['identityMode']);
    if (current.surveyId !== survey.id) throw refuse('invalid_input', 'round_other_survey', ['surveyId']);
  }
  const comparisonRoundId = input.comparisonRoundId ?? null;
  if (comparisonRoundId !== null && (input.seriesId || input.identityMode !== 'anonymous' || !(await canSelectComparison(ctx, comparisonRoundId)))) {
    throw refuse('invalid_input', 'comparison_unavailable', ['comparisonRoundId']);
  }
  const audience = await defineAudience(ctx, { definition, audienceId: current?.audienceId ?? null, owner: 'climate' });
  const values = {
    surveyRevision: revision.number,
    questionnaireVersionId: revision.questionnaireVersionId,
    seriesId: input.seriesId ?? null,
    audienceId: audience.audienceId,
    audienceVersionId: audience.version,
    dimensions,
    unitLevel,
    opensAt: input.opensAt,
    closesAt: input.closesAt,
    shareOn: input.shareOn,
    comparisonRoundId,
    shareReportingGroup: input.shareReportingGroup ?? false,
  };
  const [row] = current
    ? await ctx.tx.update(climateRound).set({ ...values, version: current.version + 1 }).where(eq(climateRound.id, current.id)).returning()
    : await ctx.tx.insert(climateRound).values({
        organizationId: ctx.organization.id,
        surveyId: survey.id,
        identityMode: input.identityMode,
        state: 'scheduled',
        scheduledBy: actorLabel(ctx),
        ...values,
      }).returning();
  const subject = { kind: roundKind, id: row!.id };
  await schedule(ctx, openRoundWork, { subject, key: openKey(row!.id), due: row!.opensAt, payload: { roundId: row!.id } });
  await recordAuditEvent(ctx, {
    action: current ? 'climate.round.rescheduled' : 'climate.round.scheduled',
    subject,
    changes: [{
      table: climateRound,
      id: row!.id,
      fields: [
        { column: climateRound.identityMode, to: row!.identityMode },
        { column: climateRound.opensAt, ...(current ? { from: current.opensAt } : {}), to: row!.opensAt },
        { column: climateRound.closesAt, ...(current ? { from: current.closesAt } : {}), to: row!.closesAt },
        climateRound.audienceVersionId,
        { column: climateRound.comparisonRoundId, to: row!.comparisonRoundId },
        { column: climateRound.shareReportingGroup, to: row!.shareReportingGroup },
      ],
    }],
  });
  return { id: row!.id, state: row!.state, version: row!.version };
});

/** The Audience definition a Round stores, as its version was defined (the kernel keeps the version). */
async function definitionOf(ctx: OperationContext, row: RoundRow): Promise<AudienceDefinition> {
  const described = await describeAudience(ctx, { version: row.audienceVersionId });
  return parseAudienceDefinition({
    groups: described.groups,
    persons: described.persons.map(person => person.personId),
    exclusions: { groups: described.exclusions.groups, persons: described.exclusions.persons.map(person => person.personId) },
  });
}

/**
 * Opens a scheduled Round now: what the command and the due work both run. `reach` says who can
 * sign in (their linked Host User); the demo story passes its own cast.
 */
export async function openNow(ctx: CommandContext, row: RoundRow, reach: Reach = linkedReach): Promise<void> {
  const survey = await findSurvey(ctx, row.surveyId);
  const content = await pinnedContent(ctx, row);
  const on = climateToday(ctx);
  const opening = await decideOpening(ctx, {
    identityMode: row.identityMode,
    surveyKind: survey.kind,
    cadenceDays: await cadenceOf(ctx, row.seriesId),
    definition: await definitionOf(ctx, row),
    audienceVersionId: row.audienceVersionId,
    dimensions: row.dimensions as GroupDimension[],
    unitLevel: row.unitLevel,
    content,
    on,
    roundId: row.id,
  }, reach);
  if (opening.refusal) {
    throw refuse('domain_rule_violated', opening.refusal.rule, null, {
      minimum: opening.minimum,
      reachable: opening.coverage.reachable,
      ...(opening.refusal.roundId ? { round: opening.refusal.roundId } : {}),
    });
  }
  const anonymous = row.identityMode === 'anonymous';
  const collection = await openCollection(ctx, anonymous
    ? {
        versionId: row.questionnaireVersionId,
        identityMode: 'anonymous',
        protocol: 'survey',
        dataClass: ANSWER_CLASS,
        minGroupSize: opening.minimum,
        dimensions: opening.plan.dimensions,
        release: {
          views: opening.plan.views,
          bands: opening.plan.bands,
          composites: opening.plan.composites,
          expectedGroups: opening.plan.expectedGroups,
        },
      }
    : { versionId: row.questionnaireVersionId, identityMode: 'identified', dataClass: ANSWER_CLASS });
  if (opening.groups.length > 0) {
    await ctx.tx.insert(climateReportingGroup).values(opening.groups.map(group => ({
      id: group.id,
      organizationId: ctx.organization.id,
      roundId: row.id,
      unitTopId: group.unitTop,
      members: group.members,
      residual: group.residual,
      admitted: group.admitted,
    })));
  }
  const audienceRows = [];
  for (const member of opening.members) {
    const admission = member.reason === null && member.userId !== null
      ? await admitRespondent(ctx, { collectionId: collection.id, respondent: { personId: member.personId, userId: member.userId }, group: member.group })
      : null;
    audienceRows.push({
      organizationId: ctx.organization.id,
      roundId: row.id,
      personId: member.personId,
      relationshipId: member.relationshipId,
      channel: admission ? 'user' as const : 'none' as const,
      reason: member.reason,
      admissionId: admission?.id ?? null,
      invitedAt: admission ? ctx.clock.now() : null,
      sharedReportingGroupId: admission && row.shareReportingGroup ? Id.schema.nullable().parse(member.group.reporting_group ?? null) : null,
    });
  }
  const inserted = audienceRows.length > 0 ? await ctx.tx.insert(climateRoundAudience).values(audienceRows).returning({ id: climateRoundAudience.id }) : [];
  const now = ctx.clock.now();
  await ctx.tx.update(climateRound).set({
    state: 'open',
    opensAt: Instant.compare(row.opensAt, now) > 0 ? now : row.opensAt,
    collectionId: collection.id,
    minimum: collection.minGroupSize,
    releasePlan: anonymous
      ? {
          dimensions: opening.plan.dimensions,
          views: opening.plan.views,
          composites: opening.plan.composites,
          groupCoverage: Object.fromEntries(opening.groups.map(group => [group.id, group.coverage])),
        }
      : null,
    dimensions: opening.dimensions,
    totalOnly: opening.totalOnly,
    inScope: opening.coverage.inScope,
    reachable: opening.coverage.reachable,
    openedAt: now,
    openedBy: actorLabel(ctx),
    openedByPersonId: ctx.actor.kind === 'user' ? await linkedPersonOf(ctx) : null,
    version: row.version + 1,
  }).where(eq(climateRound.id, row.id));
  const subject = { kind: roundKind, id: row.id };
  await cancel(ctx, openRoundWork, { key: openKey(row.id) });
  await schedule(ctx, closeRoundWork, { subject, key: closeKey(row.id), due: row.closesAt, payload: { roundId: row.id } });
  await publish(ctx, roundOpened, { subject, data: { roundId: row.id } });
  await recordAuditEvent(ctx, {
    action: 'climate.round.opened',
    subject,
    changes: [
      { table: climateRound, id: row.id, fields: [{ column: climateRound.state, from: 'scheduled', to: 'open' }, { column: climateRound.inScope, to: opening.coverage.inScope }, { column: climateRound.reachable, to: opening.coverage.reachable }] },
      ...opening.groups.map(group => ({ table: climateReportingGroup, id: group.id, fields: [{ column: climateReportingGroup.admitted, to: group.admitted }] })),
      ...inserted.map(entry => ({ table: climateRoundAudience, id: entry.id, fields: [climateRoundAudience.channel] })),
    ],
  });
}

/** The pinned revision's content. */
async function pinnedContent(ctx: OperationContext, row: RoundRow) {
  const [revision] = await ctx.tx.select({ content: climateSurveyRevision.content }).from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id),
    eq(climateSurveyRevision.surveyId, row.surveyId),
    eq(climateSurveyRevision.number, row.surveyRevision),
  ));
  if (!revision) throw notFound('climate_survey');
  return revision.content;
}

export const openRound = defineCommand('climate.openRound', async (ctx, input: { roundId: Id }): Promise<RoundSaved> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const row = await findRound(ctx, input.roundId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', 'round_not_scheduled');
  if (Instant.compare(row.closesAt, ctx.clock.now()) <= 0) throw refuse('domain_rule_violated', 'round_closing_passed');
  await openNow(ctx, row);
  const opened = await findRound(ctx, row.id);
  return { id: opened.id, state: opened.state, version: opened.version };
});

/** Closes an open Round and records its outcome: what the command and the due work both run. */
export async function closeNow(ctx: CommandContext, row: RoundRow): Promise<RoundState> {
  if (!row.collectionId) throw new TypeError('An open Round has its Collection');
  await closeCollection(ctx, { collectionId: row.collectionId });
  const outcome: RoundState = row.identityMode === 'anonymous'
    ? (await readRelease(ctx, { collectionId: row.collectionId, view: 'total' })).outcome
    : 'closed';
  const now = ctx.clock.now();
  await ctx.tx.update(climateRound).set({ state: outcome, closedAt: now, version: row.version + 1 }).where(eq(climateRound.id, row.id));
  if (outcome === 'released') await scheduleCommentDisposal(ctx, { id: row.id, collectionId: row.collectionId, closedAt: now });
  const subject = { kind: roundKind, id: row.id };
  await cancel(ctx, closeRoundWork, { key: closeKey(row.id) });
  await publish(ctx, roundReleased, { subject, data: { roundId: row.id, outcome: outcome as 'released' | 'insufficient' | 'closed' } });
  await recordAuditEvent(ctx, {
    action: 'climate.round.closed',
    subject,
    changes: [{ table: climateRound, id: row.id, fields: [{ column: climateRound.state, from: 'open', to: outcome }] }],
  });
  return outcome;
}

export const closeRound = defineCommand('climate.closeRound', async (ctx, input: { roundId: Id }): Promise<RoundSaved> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const row = await findRound(ctx, input.roundId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.suggestionMonth) throw refuse('domain_rule_violated', 'open_channel_fixed');
  if (row.seriesId) {
    const [series] = await ctx.tx.select({ kind: climateSeries.kind }).from(climateSeries)
      .where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.id, row.seriesId)));
    if (series?.kind === 'journey') throw refuse('domain_rule_violated', 'journey_window_automatic');
  }
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'round_not_open');
  if (Instant.compare(ctx.clock.now(), row.closesAt) < 0) throw refuse('domain_rule_violated', 'round_not_due', null, { closesAt: row.closesAt });
  const state = await closeNow(ctx, row);
  return { id: row.id, state, version: row.version + 1 };
});

export const cancelRound = defineCommand('climate.cancelRound', async (ctx, input: { roundId: Id }): Promise<RoundSaved> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const row = await findRound(ctx, input.roundId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', 'round_cancel_before_opening');
  await ctx.tx.update(climateRound).set({ state: 'cancelled', version: row.version + 1 }).where(eq(climateRound.id, row.id));
  await cancel(ctx, openRoundWork, { key: openKey(row.id) });
  await recordAuditEvent(ctx, {
    action: 'climate.round.cancelled',
    subject: { kind: roundKind, id: row.id },
    changes: [{ table: climateRound, id: row.id, fields: [{ column: climateRound.state, from: 'scheduled', to: 'cancelled' }] }],
  });
  return { id: row.id, state: 'cancelled', version: row.version + 1 };
});

/** Due work: opens a Round still scheduled at its opening instant. */
export async function onOpenDue(ctx: CommandContext, roundId: Id): Promise<void> {
  const row = await findRound(ctx, roundId, { lock: true }).catch(() => null);
  if (!row || row.state !== 'scheduled') return;
  if (Instant.compare(row.opensAt, ctx.clock.now()) > 0) return;
  await openNow(ctx, row);
}

/** Due work: closes a Round still open at its closing instant. */
export async function onCloseDue(ctx: CommandContext, roundId: Id): Promise<void> {
  const row = await findRound(ctx, roundId, { lock: true }).catch(() => null);
  if (!row || row.state !== 'open') return;
  if (Instant.compare(ctx.clock.now(), row.closesAt) < 0) return;
  await closeNow(ctx, row);
}
