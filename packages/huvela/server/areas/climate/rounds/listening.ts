import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext, linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineAudience, parseAudienceDefinition, snapshotAudience } from '../../../kernel/audience';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { DEFAULT_COMMENT_MINIMUM, admitRespondent, openCollection, organizationMinimum, submitAnswers, surveyMeetsMinimum } from '../../../kernel/questionnaire';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { carrySuggestionReviewers } from '../comments/policy';
import { OPEN_QUESTION_LENGTH } from '../surveys/domain/content';
import { CLIMATE_MANAGE, actorLabel, climateToday, requirePermission } from '../surveys/kinds';
import { latestRevision, publishSurvey, saveSurveyDraft } from '../surveys/surveys';
import { inScopeOf, membersOf } from './audience';
import { roundKind, roundOpened, seriesKind } from './kinds';
import { SUGGESTION_TEXT, SUGGESTION_TOPIC, SUGGESTION_TOPICS, type SuggestionTopic, suggestionContent } from './listening-content';
import { closeNow } from './rounds';
import { climateRound, climateRoundAudience, climateSeries } from './schema';

const SELF = 'huvela.self.use';
const SUGGEST = '/huvela/me/listening/suggest';
const startOfDay = (day: LocalDate) => Instant.startOfDay(day, TimeZone.utc);
const monthOf = (day: LocalDate) => LocalDate.parse(`${day.slice(0, 7)}-01`);

type Series = typeof climateSeries.$inferSelect;
type Round = typeof climateRound.$inferSelect;
export const rollSuggestionWindow = defineWorkKind('climate.rollSuggestionWindow', z.object({ seriesId: Id.schema }));

function fail(code: 'no_access' | 'domain_rule_violated' | 'invalid_input', reason: string): never {
  throw new HuvelaError(code, { i18nKey: `huvela.climate.listening.errors.${reason}` });
}

async function boxSeries(ctx: OperationContext, options: { lock?: boolean } = {}): Promise<Series | undefined> {
  const query = ctx.tx.select().from(climateSeries).where(and(eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.kind, 'open_channel')));
  const [series] = await (options.lock ? query.for('update') : query);
  return series;
}

async function scheduleWindow(ctx: CommandContext, series: Series, due: Instant) {
  // The due instant is part of the key: running work must not replace itself.
  await schedule(ctx, rollSuggestionWindow, { subject: { kind: seriesKind, id: series.id }, key: `${series.id}:${due}`, due, payload: { seriesId: series.id } });
}

async function openWindow(ctx: CommandContext, series: Series, month: LocalDate): Promise<Round> {
  const revision = await latestRevision(ctx, series.surveyId);
  if (!revision) throw new TypeError('The Suggestion Box has a published design');
  const minimum = Math.max(DEFAULT_COMMENT_MINIMUM, (await organizationMinimum(ctx, { family: 'survey' })).minGroupSize);
  const releasePlan = { views: [], commentMinimum: minimum };
  const collection = await openCollection(ctx, {
    versionId: revision.questionnaireVersionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment', minGroupSize: minimum, release: releasePlan,
  });
  const definition = parseAudienceDefinition({
    groups: [[{ kind: 'relationship_kind', values: ['employee', 'intern', 'officer', 'contractor', 'external_worker'] }]],
    persons: [], exclusions: { groups: [], persons: [] },
  });
  const audience = await defineAudience(ctx, { definition, owner: 'climate' });
  // Freeze a cohort for reviewer separation, independent of who actually submits.
  const on = climateToday(ctx);
  const snapshot = await snapshotAudience(ctx, { version: audience.version, on });
  const cohort = inScopeOf(await membersOf(ctx, definition, on, snapshot ?? undefined), false);
  const linked = await linkedUsersOf(ctx, cohort.map(member => member.personId));
  const endsOn = LocalDate.addMonths(month, 1);
  const [row] = await ctx.tx.insert(climateRound).values({
    organizationId: ctx.organization.id, surveyId: series.surveyId, seriesId: series.id, suggestionMonth: month, surveyRevision: revision.number,
    questionnaireVersionId: revision.questionnaireVersionId, collectionId: collection.id,
    audienceId: audience.audienceId, audienceVersionId: audience.version,
    identityMode: 'anonymous', state: 'open', opensAt: startOfDay(month), openedAt: ctx.clock.now(), closesAt: startOfDay(endsOn), shareOn: endsOn,
    scheduledBy: series.savedBy, openedBy: series.savedBy, totalOnly: true, minimum: collection.minGroupSize, releasePlan,
    inScope: cohort.length, reachable: linked.size,
  }).returning();
  const round = row!;
  if (cohort.length) {
    const members = await ctx.tx.insert(climateRoundAudience).values(cohort.map(member => ({
      organizationId: ctx.organization.id, roundId: round.id, personId: member.personId, relationshipId: member.facts.relationshipId,
      channel: linked.has(member.personId) ? 'user' as const : 'none' as const,
      reason: linked.has(member.personId) ? null : 'no_user' as const,
    }))).returning({ id: climateRoundAudience.id });
    await recordAuditEvent(ctx, { action: 'climate.suggestion_window.cohort_frozen', subject: { kind: roundKind, id: round.id },
      changes: members.map(({ id }) => ({ table: climateRoundAudience, id, fields: [climateRoundAudience.channel] })) });
  }
  const subject = { kind: roundKind, id: round.id };
  await scheduleWindow(ctx, series, round.closesAt);
  await publish(ctx, roundOpened, { subject, data: { roundId: round.id } });
  await recordAuditEvent(ctx, { action: 'climate.suggestion_window.opened', subject, changes: [{ table: climateRound, id: round.id, fields: [climateRound.state] }] });
  return round;
}

/** All callers hold the Series row lock, so a submission and the window rollover cannot cross. */
async function currentWindow(ctx: CommandContext, series: Series): Promise<Round> {
  const now = ctx.clock.now();
  const month = monthOf(climateToday(ctx));
  const [round] = await ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.seriesId, series.id), eq(climateRound.state, 'open'),
  )).orderBy(desc(climateRound.opensAt)).limit(1).for('update');
  if (!round) return openWindow(ctx, series, month);
  if (Instant.compare(now, round.closesAt) < 0) return round;
  const firstEnd = startOfDay(LocalDate.addMonths(round.suggestionMonth!, 1));
  const extendedOn = LocalDate.addMonths(round.suggestionMonth!, 2);
  const extendedEnd = startOfDay(extendedOn);
  if (round.closesAt === firstEnd && Instant.compare(now, extendedEnd) < 0 && !(await surveyMeetsMinimum(ctx, round.collectionId!))) {
    const [extended] = await ctx.tx.update(climateRound).set({ closesAt: extendedEnd, shareOn: extendedOn, version: round.version + 1 })
      .where(eq(climateRound.id, round.id)).returning();
    await scheduleWindow(ctx, series, extendedEnd);
    await recordAuditEvent(ctx, { action: 'climate.suggestion_window.extended', subject: { kind: roundKind, id: round.id }, changes: [
      { table: climateRound, id: round.id, fields: [{ column: climateRound.closesAt, from: firstEnd, to: extendedEnd }] },
    ] });
    return extended!;
  }
  await closeNow(ctx, round);
  const next = await openWindow(ctx, series, month);
  await carrySuggestionReviewers(ctx, round.id, next.id);
  return next;
}

export async function onSuggestionWindowDue(ctx: CommandContext, seriesId: Id): Promise<void> {
  const series = await boxSeries(ctx, { lock: true });
  if (series?.id === seriesId) await currentWindow(ctx, series);
}

export const startSuggestionBox = defineCommand('climate.startSuggestionBox', async (ctx, input: { hrContact?: string; ethicsAddress?: string }) => {
  requirePermission(ctx, CLIMATE_MANAGE);
  if (await boxSeries(ctx)) fail('domain_rule_violated', 'already_configured');
  if ([input.hrContact, input.ethicsAddress].some(contact => contact !== undefined && contact.trim().length > 300)) fail('invalid_input', 'contact_too_long');
  const draft = await saveSurveyDraft(ctx, { kind: 'custom', content: suggestionContent });
  await publishSurvey(ctx, { surveyId: draft.id });
  const [series] = await ctx.tx.insert(climateSeries).values({
    organizationId: ctx.organization.id, surveyId: draft.id, kind: 'open_channel', savedAt: ctx.clock.now(), savedBy: actorLabel(ctx),
    hrContact: input.hrContact?.trim() || null, ethicsAddress: input.ethicsAddress?.trim() || null,
  }).onConflictDoNothing().returning();
  if (!series) fail('domain_rule_violated', 'already_configured');
  const round = await openWindow(ctx, series, monthOf(climateToday(ctx)));
  await recordAuditEvent(ctx, { action: 'climate.suggestion_box.started', subject: { kind: seriesKind, id: series.id }, changes: [
    { table: climateSeries, id: series.id, fields: [climateSeries.kind, climateSeries.hrContact, climateSeries.ethicsAddress] },
  ] });
  return { seriesId: series.id, surveyId: series.surveyId, roundId: round.id };
});

const submitSuggestionCommand = defineCommand('climate.submitSuggestion', async (ctx, input: { text: string; topic?: SuggestionTopic | undefined }) => {
  requirePermission(ctx, SELF);
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > OPEN_QUESTION_LENGTH) fail('invalid_input', 'suggestion_length');
  if (input.topic !== undefined && !SUGGESTION_TOPICS.includes(input.topic)) fail('invalid_input', 'suggestion_topic');
  const { personId } = await accessContext(ctx);
  if (!personId || ctx.actor.kind !== 'user') fail('no_access', 'worker_required');
  const on = climateToday(ctx);
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
  if (!relationships.some(candidate => candidate.start <= on && (candidate.end === null || candidate.end >= on))) fail('no_access', 'worker_required');
  return submitFor(ctx, { personId, userId: ctx.actor.userId, text, topic: input.topic });
});

// The Person/Collection admission is the replay guard. HTTP options must not store a second
// fingerprint of the suggestion in the generic command idempotency ledger.
export const submitSuggestion: typeof submitSuggestionCommand = Object.assign(
  (...[ctx, input]: Parameters<typeof submitSuggestionCommand>) => submitSuggestionCommand(ctx, input),
  { kind: submitSuggestionCommand.kind, operation: submitSuggestionCommand.operation },
);

/** Shared with the fictional cast adapter; only the command above accepts a request. */
export async function submitFor(ctx: CommandContext, input: { personId: Id; userId: string; text: string; topic?: SuggestionTopic | undefined }) {
  const series = await boxSeries(ctx, { lock: true });
  if (!series) fail('domain_rule_violated', 'box_not_configured');
  const round = await currentWindow(ctx, series);
  const admission = await admitRespondent(ctx, { collectionId: round.collectionId!, respondent: { personId: input.personId, userId: input.userId } }).catch((error: unknown) => {
    if (error instanceof HuvelaError && error.i18nKey === 'huvela.questionnaire.errors.already_admitted') fail('domain_rule_violated', 'already_submitted');
    throw error;
  });
  await submitAnswers(ctx, { admissionId: admission.id, answers: { [SUGGESTION_TEXT]: input.text, ...(input.topic ? { [SUGGESTION_TOPIC]: input.topic } : {}) } });
  await recordAuditEvent(ctx, { action: 'climate.suggestion.submitted', subject: { kind: roundKind, id: round.id } });
  return { accepted: true as const };
}

type ExternalDoor = 'hr' | 'ethics';
export type SpeakUpDestination = { readonly href?: string | null; readonly address?: string | null };
export type SpeakUpLink = (ctx: OperationContext) => Promise<SpeakUpDestination | null>;
const links = new Map<ExternalDoor, SpeakUpLink>();

/** Composition supplies the destinations, never the fixed copy or the Suggestion Box. */
export function registerSpeakUpLink(door: ExternalDoor, link: SpeakUpLink): () => void {
  const previous = links.get(door);
  links.set(door, link);
  return () => {
    if (previous) links.set(door, previous);
    else links.delete(door);
  };
}

export interface SpeakUpDoor {
  readonly kind: ExternalDoor | 'suggestion';
  readonly href: string | null;
  readonly address: string | null;
}

export const speakUpDoors = defineQuery('climate.speakUpDoors', async (ctx, _input: Record<string, never>): Promise<{ doors: readonly SpeakUpDoor[]; boxOpen: boolean }> => {
  requirePermission(ctx, SELF);
  const series = await boxSeries(ctx);
  const hr = await links.get('hr')?.(ctx);
  const ethics = await links.get('ethics')?.(ctx);
  const href = (destination: SpeakUpDestination | null | undefined) => {
    const value = destination?.href;
    return value && /^(?:\/huvela\/|https:\/\/)/u.test(value) && !value.includes('\\') ? value : null;
  };
  const hrHref = href(hr);
  const ethicsHref = href(ethics);
  return { boxOpen: Boolean(series), doors: [
    { kind: 'hr', href: hrHref, address: hrHref ? null : hr?.address ?? series?.hrContact ?? null },
    { kind: 'suggestion', href: SUGGEST, address: null },
    { kind: 'ethics', href: ethicsHref, address: ethicsHref ? null : ethics?.address ?? series?.ethicsAddress ?? null },
  ] };
});
