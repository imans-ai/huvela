/**
 * Applications: one Person taking one instrument, from the offer to the result.
 *
 * - `offer`: a campaign of `huvela.assessments.manage` offers an instrument to a list of people; each
 *   gets an Application `offered`, which expires silently after 30 days. The owner sees `campaigns`
 *   and `campaignTotals` only: the invited count and completion as a bucket, for ten or more invited;
 *   nothing per person, nothing to the manager, no Task.
 * - `start` (self-started from the catalogue) and `accept` (an offer) both record the Acceptance of
 *   the notice, the hash of exactly the text `notice` returned, and admit the Person to the
 *   instrument's identified Collection about the Application. `decline` is invisible to everyone.
 * - Answering: `applicationToAnswer` (the items in the Application's locale and the saved draft),
 *   `saveDraft` and `complete`, which submits the answers to the engine and scores them on submission.
 * - `myApplications`: the viewer's own, read through the self rule only.
 *
 * Hidden: the gates (rights, translation, the pack's classification and professional rules), the
 * re-take interval (a deleted result still counts), one open Application per instrument, the
 * engine's Collection, Admission and draft, scoring, and the totals' minimum.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import {
  type AnswerValue, admissionStatus, admissionToAnswer, admitRespondent, collectionResponses, saveDraftAnswers, submitAnswers,
} from '../../kernel/questionnaire';
import type { Instant, LocalDate } from '../../kernel/time';
import { viewerPerson } from './actors';
import { type InstrumentRow, type VersionRow, availableVersion, findInstrument, findVersion, textIn } from './catalogue';
import { type CampaignTotals, campaignTotals as totalsOf, offerExpired, offerExpiresOn, retakeOpensOn, validUntil } from './domain/lifecycle';
import { noticeCanonical, noticeParagraphs } from './domain/notice';
import { factorScores } from './domain/scoring';
import { offeredLocales, professionalById, refusalFor } from './gates';
import {
  ASSESSMENTS_MANAGE, ASSESSMENTS_USE, actorLabel, applicationKind, assessmentsToday, campaignKind, notFound, refuse, requirePermission, resultKind,
} from './kinds';
import {
  type ApplicationState, type LocalizedText, type ResultState, assessmentsApplication, assessmentsCampaign, assessmentsResult,
} from './schema';

type ApplicationRow = typeof assessmentsApplication.$inferSelect;

/** The most people one campaign offers to. */
export const CAMPAIGN_LIMIT = 500;

const OPEN_STATES: readonly ApplicationState[] = ['offered', 'accepted', 'in_progress'];

export async function findApplication(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ApplicationRow> {
  const query = ctx.tx.select().from(assessmentsApplication)
    .where(and(eq(assessmentsApplication.organizationId, ctx.organization.id), eq(assessmentsApplication.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('assessment_application');
  return row;
}

/** One of the viewer's own Applications; anyone else's is "not found", so its existence is not revealed. */
async function ownApplication(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ApplicationRow> {
  const personId = await linkedPersonOf(ctx);
  const row = await findApplication(ctx, id, options);
  if (personId === null || row.personId !== personId) throw notFound('assessment_application');
  return row;
}

/** The state as the Person sees it today: an unanswered offer past its day is expired. */
export const effectiveState = (row: Pick<ApplicationRow, 'state' | 'expiresOn'>, today: LocalDate): ApplicationState =>
  (row.state === 'offered' && offerExpired(row.expiresOn, today) ? 'expired' : row.state);

/** The self rule's check before a Person writes about their own assessment. */
async function authorizeSelf(ctx: OperationContext, personId: Id): Promise<void> {
  await authorize(ctx, { capability: ASSESSMENTS_USE, subject: { personId }, classes: ['performance'], selfOnly: true });
}

// ---------------------------------------------------------------------------------------------
// The notice

export interface NoticeView {
  readonly locale: string;
  readonly paragraphs: readonly string[];
  /** What `start` and `accept` send back as `notice.hash`. */
  readonly hash: string;
}

function noticeOf(version: VersionRow, locale: string, supervised: boolean): NoticeView {
  const paragraphs = noticeParagraphs(locale, { instrumentName: version.name, validityMonths: version.validityMonths, supervised });
  const hash = createHash('sha256').update(noticeCanonical(locale, paragraphs)).digest('hex');
  return { locale, paragraphs, hash };
}

/** The notice of an instrument in a locale it is offered in, with the hash to accept it by. */
export const notice = defineQuery('assessments.notice', async (ctx, input: { instrumentId: Id; locale: string; applicationId?: Id | null }): Promise<NoticeView> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const application = input.applicationId ? await ownApplication(ctx, input.applicationId) : null;
  const instrument = await findInstrument(ctx, application?.instrumentId ?? input.instrumentId);
  const version = application ? await findVersion(ctx, application.instrumentVersionId) : await availableVersion(ctx, instrument);
  if (!(await offeredLocales(ctx, version)).includes(input.locale)) throw refuse('domain_rule_violated', 'locale_not_offered', ['locale']);
  return noticeOf(version, input.locale, application?.professionalId != null);
});

export interface NoticeAcceptance {
  readonly hash: string;
  readonly confirmed: boolean;
}

// ---------------------------------------------------------------------------------------------
// Starting, accepting, declining

/** The day the last computed result of this instrument was completed, a deleted one included. */
async function lastCompletedOn(ctx: OperationContext, personId: Id, instrumentId: Id): Promise<LocalDate | null> {
  const [last] = await ctx.tx.select({ completedOn: assessmentsResult.completedOn }).from(assessmentsResult)
    .where(and(
      eq(assessmentsResult.organizationId, ctx.organization.id),
      eq(assessmentsResult.personId, personId),
      eq(assessmentsResult.instrumentId, instrumentId),
      eq(assessmentsResult.origin, 'computed'),
    ))
    .orderBy(desc(assessmentsResult.completedOn))
    .limit(1);
  return last?.completedOn ?? null;
}

async function openApplications(ctx: OperationContext, personId: Id, instrumentId: Id, today: LocalDate): Promise<ApplicationRow[]> {
  const rows = await ctx.tx.select().from(assessmentsApplication)
    .where(and(
      eq(assessmentsApplication.organizationId, ctx.organization.id),
      eq(assessmentsApplication.personId, personId),
      eq(assessmentsApplication.instrumentId, instrumentId),
      inArray(assessmentsApplication.state, [...OPEN_STATES]),
    ));
  return rows.filter(row => effectiveState(row, today) !== 'expired');
}

/** Refuses a re-take inside the interval. */
async function checkRetake(ctx: OperationContext, personId: Id, instrumentId: Id, version: VersionRow, today: LocalDate): Promise<void> {
  const last = await lastCompletedOn(ctx, personId, instrumentId);
  if (last === null) return;
  const opensOn = retakeOpensOn(last, version.retakeMonths);
  if (today < opensOn) throw refuse('domain_rule_violated', 'retake_too_soon', null, { opensOn });
}

/** Checks the notice, the gates, admits the Person and records the Acceptance on the Application. */
async function begin(ctx: CommandContext, row: ApplicationRow, instrument: InstrumentRow, input: { locale: string; notice: NoticeAcceptance }): Promise<ApplicationRow> {
  const today = assessmentsToday(ctx);
  const version = await findVersion(ctx, row.instrumentVersionId);
  const refusal = await refusalFor(ctx, { instrumentId: instrument.id, version, personId: row.personId, locale: input.locale, professionalId: row.professionalId, today });
  if (refusal) throw refuse('domain_rule_violated', refusal, refusal === 'locale_not_offered' ? ['locale'] : null);
  if (input.notice?.confirmed !== true) throw refuse('invalid_input', 'confirmation_required', ['notice', 'confirmed']);
  const shown = noticeOf(version, input.locale, row.professionalId !== null);
  if (input.notice.hash !== shown.hash) throw refuse('invalid_input', 'notice_changed', ['notice', 'hash']);
  if (instrument.collectionId === null || instrument.availableVersionId !== version.id) throw refuse('domain_rule_violated', 'instrument_not_available');
  const admission = await admitRespondent(ctx, {
    collectionId: instrument.collectionId,
    respondent: { personId: row.personId },
    about: { kind: applicationKind, id: row.id },
  });
  const [updated] = await ctx.tx.update(assessmentsApplication)
    .set({
      state: 'accepted',
      locale: input.locale,
      noticeHash: shown.hash,
      noticeAcceptedAt: ctx.clock.now(),
      collectionId: instrument.collectionId,
      admissionId: admission.id,
      version: row.version + 1,
    })
    .where(eq(assessmentsApplication.id, row.id))
    .returning();
  return updated!;
}

export interface ApplicationStarted {
  readonly id: Id;
  readonly state: ApplicationState;
  readonly version: number;
}

/**
 * Starts an Application of an instrument from the catalogue, for the viewer, in a locale it is
 * offered in, accepting its notice (send the hash `notice` returned). Refused for a supervised
 * instrument, inside the re-take interval, while another Application of it is open, and by any gate.
 */
export const start = defineCommand('assessments.start', async (ctx, input: { instrumentId: Id; locale: string; notice: NoticeAcceptance; id?: Id }): Promise<ApplicationStarted> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await viewerPerson(ctx);
  await authorizeSelf(ctx, personId);
  const today = assessmentsToday(ctx);
  const instrument = await findInstrument(ctx, input.instrumentId, { lock: true });
  if (instrument.origin === 'external_result') throw refuse('domain_rule_violated', 'external_not_applied');
  const version = await availableVersion(ctx, instrument);
  if (version.conditions.mode === 'supervised') throw refuse('domain_rule_violated', 'supervised');
  if ((await openApplications(ctx, personId, instrument.id, today)).length > 0) throw refuse('domain_rule_violated', 'application_open');
  await checkRetake(ctx, personId, instrument.id, version, today);
  const [created] = await ctx.tx.insert(assessmentsApplication).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    personId,
    instrumentId: instrument.id,
    instrumentVersionId: version.id,
    state: 'accepted',
  }).returning();
  const begun = await begin(ctx, created!, instrument, input);
  await recordAuditEvent(ctx, {
    action: 'assessments.application.started',
    subject: { kind: applicationKind, id: begun.id, personId },
    changes: [{ table: assessmentsApplication, id: begun.id, fields: [{ column: assessmentsApplication.state, to: 'accepted' }, assessmentsApplication.noticeHash] }],
  });
  return { id: begun.id, state: begun.state, version: begun.version };
});

/** Accepts an offer, in a locale the instrument is offered in, with its notice (send the version last read). */
export const accept = defineCommand('assessments.accept', async (ctx, input: { applicationId: Id; locale: string; notice: NoticeAcceptance }): Promise<ApplicationStarted> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownApplication(ctx, input.applicationId, { lock: true });
  ctx.expectVersion(row.version);
  await authorizeSelf(ctx, row.personId);
  const today = assessmentsToday(ctx);
  if (effectiveState(row, today) !== 'offered') throw refuse('domain_rule_violated', 'not_offered');
  const instrument = await findInstrument(ctx, row.instrumentId, { lock: true });
  if (instrument.state !== 'available') throw refuse('domain_rule_violated', 'instrument_not_available');
  await checkRetake(ctx, row.personId, instrument.id, await findVersion(ctx, row.instrumentVersionId), today);
  const begun = await begin(ctx, row, instrument, input);
  await recordAuditEvent(ctx, {
    action: 'assessments.application.accepted',
    subject: { kind: applicationKind, id: row.id, personId: row.personId },
    changes: [{ table: assessmentsApplication, id: row.id, fields: [{ column: assessmentsApplication.state, from: 'offered', to: 'accepted' }, assessmentsApplication.noticeHash] }],
  });
  return { id: begun.id, state: begun.state, version: begun.version };
});

/** Declines an offer. Nobody is told, and no total shows it. */
export const decline = defineCommand('assessments.decline', async (ctx, input: { applicationId: Id }): Promise<ApplicationStarted> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownApplication(ctx, input.applicationId, { lock: true });
  ctx.expectVersion(row.version);
  await authorizeSelf(ctx, row.personId);
  if (effectiveState(row, assessmentsToday(ctx)) !== 'offered') throw refuse('domain_rule_violated', 'not_offered');
  const [updated] = await ctx.tx.update(assessmentsApplication)
    .set({ state: 'declined', version: row.version + 1 })
    .where(eq(assessmentsApplication.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'assessments.application.declined',
    subject: { kind: applicationKind, id: row.id, personId: row.personId },
    changes: [{ table: assessmentsApplication, id: row.id, fields: [{ column: assessmentsApplication.state, from: 'offered', to: 'declined' }] }],
  });
  return { id: updated!.id, state: updated!.state, version: updated!.version };
});

// ---------------------------------------------------------------------------------------------
// Answering

export interface ApplicationToAnswer {
  readonly id: Id;
  readonly state: ApplicationState;
  readonly version: number;
  readonly locale: string;
  readonly name: string;
  readonly instructions: string;
  readonly disclaimer: string;
  /** The five points of the scale, lowest first. */
  readonly scale: readonly string[];
  readonly items: readonly { readonly id: string; readonly text: string }[];
  readonly draft: { readonly answers: Readonly<Record<string, AnswerValue>>; readonly version: number } | null;
}

/** The items of one of the viewer's Applications in its locale, with the draft to resume from. */
export const applicationToAnswer = defineQuery('assessments.applicationToAnswer', async (ctx, input: { applicationId: Id }): Promise<ApplicationToAnswer> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownApplication(ctx, input.applicationId);
  if ((row.state !== 'accepted' && row.state !== 'in_progress') || row.admissionId === null || row.locale === null) {
    throw refuse('domain_rule_violated', 'not_answerable');
  }
  const version = await findVersion(ctx, row.instrumentVersionId);
  const definition = version.definition!;
  const locale = row.locale;
  const admission = await admissionToAnswer(ctx, { admissionId: row.admissionId });
  return {
    id: row.id,
    state: row.state,
    version: row.version,
    locale,
    name: textIn(version.name, locale),
    instructions: textIn(definition.instructions, locale),
    disclaimer: textIn(version.disclaimer, locale),
    scale: definition.scaleLabels.map(label => textIn(label, locale)),
    items: definition.items.map(item => ({ id: item.id, text: textIn(item.text, locale) })),
    draft: admission.draft ? { answers: admission.draft.answers, version: admission.draft.version } : null,
  };
});

/** Saves the viewer's unsent answers (send the draft's version last read, 0 for none). */
export const saveDraft = defineCommand('assessments.saveDraft', async (ctx, input: {
  applicationId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
  expectedVersion: number;
}): Promise<{ readonly applicationId: Id; readonly draftVersion: number }> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownApplication(ctx, input.applicationId, { lock: true });
  if ((row.state !== 'accepted' && row.state !== 'in_progress') || row.admissionId === null) throw refuse('domain_rule_violated', 'not_answerable');
  const draft = await saveDraftAnswers(ctx, { admissionId: row.admissionId, answers: input.answers, expectedVersion: input.expectedVersion });
  if (row.state === 'accepted') {
    await ctx.tx.update(assessmentsApplication).set({ state: 'in_progress', version: row.version + 1 }).where(eq(assessmentsApplication.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'assessments.application.in_progress',
      subject: { kind: applicationKind, id: row.id, personId: row.personId },
      changes: [{ table: assessmentsApplication, id: row.id, fields: [{ column: assessmentsApplication.state, from: 'accepted', to: 'in_progress' }] }],
    });
  }
  return { applicationId: row.id, draftVersion: draft.version };
});

export interface ApplicationCompleted {
  readonly applicationId: Id;
  readonly resultId: Id;
  readonly resultState: ResultState;
}

/**
 * Sends the viewer's answers to the engine, once, and scores them on submission: per factor, the
 * mean of its keyed items to one decimal. The result is available at once, or awaits the Feedback
 * Session when the instrument requires one (the professional releases it).
 */
export const complete = defineCommand('assessments.complete', async (ctx, input: {
  applicationId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
  resultId?: Id;
}): Promise<ApplicationCompleted> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownApplication(ctx, input.applicationId, { lock: true });
  if ((row.state !== 'accepted' && row.state !== 'in_progress') || row.admissionId === null) throw refuse('domain_rule_violated', 'not_answerable');
  await authorizeSelf(ctx, row.personId);
  const version = await findVersion(ctx, row.instrumentVersionId);
  let answers = input.answers;
  if ((await admissionStatus(ctx, { admissionId: row.admissionId })).state === 'answered') {
    // Answered on the engine's own page: score what was stored.
    const [stored] = await collectionResponses(ctx, {
      collectionId: row.collectionId!,
      about: { kind: applicationKind, id: row.id },
      reader: { capability: ASSESSMENTS_USE, subject: { personId: row.personId } },
    });
    if (!stored) throw refuse('domain_rule_violated', 'not_answerable');
    answers = stored.answers;
  }
  else {
    await submitAnswers(ctx, { admissionId: row.admissionId, answers });
  }
  const scores = factorScores(version.factors, answers);
  const today = assessmentsToday(ctx);
  const state: ResultState = version.feedback === 'required' ? 'awaiting_feedback' : 'available';
  const resultId = input.resultId ?? newId();
  await ctx.tx.insert(assessmentsResult).values({
    id: resultId,
    organizationId: ctx.organization.id,
    applicationId: row.id,
    personId: row.personId,
    instrumentId: row.instrumentId,
    instrumentVersionId: version.id,
    origin: 'computed',
    state,
    scores: scores.flatMap(item => (item.score === null ? [] : [{ factor: item.factor, score: item.score }])),
    scoringVersion: version.scoringVersion,
    locale: row.locale,
    completedOn: today,
    validUntil: validUntil(today, version.validityMonths),
    recordedBy: actorLabel(ctx),
  });
  await ctx.tx.update(assessmentsApplication)
    .set({ state: 'completed', completedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(assessmentsApplication.id, row.id));
  // Never a score in an event: the fields are named, without their values.
  await recordAuditEvent(ctx, {
    action: 'assessments.result.computed',
    subject: { kind: resultKind, id: resultId, personId: row.personId },
    changes: [
      { table: assessmentsResult, id: resultId, fields: [assessmentsResult.scores] },
      { table: assessmentsApplication, id: row.id, fields: [{ column: assessmentsApplication.state, from: row.state, to: 'completed' }] },
    ],
  });
  return { applicationId: row.id, resultId, resultState: state };
});

// ---------------------------------------------------------------------------------------------
// The viewer's list

export interface MyApplication {
  readonly id: Id;
  readonly instrumentId: Id;
  readonly name: LocalizedText;
  readonly state: ApplicationState;
  readonly version: number;
  readonly locale: string | null;
  readonly offered: boolean;
  readonly expiresOn: LocalDate | null;
  readonly supervised: boolean;
  readonly completedAt: Instant | null;
  readonly result: { readonly id: Id; readonly state: ResultState; readonly origin: 'computed' | 'external'; readonly validUntil: LocalDate; readonly old: boolean } | null;
}

/** The viewer's Applications, newest first, read through the self rule only. */
export const myApplications = defineQuery('assessments.myApplications', async (ctx, _input: Record<string, never>): Promise<MyApplication[]> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await viewerPerson(ctx);
  const today = assessmentsToday(ctx);
  const rows = await readWithAccess(ctx, {
    capability: ASSESSMENTS_USE,
    subjectKind: applicationKind,
    subject: { person: assessmentsApplication.personId },
    tables: [assessmentsApplication, assessmentsResult],
    selfOnly: true,
    query: async ({ where, select }) => ctx.tx.select({
      id: assessmentsApplication.id,
      instrumentId: assessmentsApplication.instrumentId,
      versionId: assessmentsApplication.instrumentVersionId,
      state: assessmentsApplication.state,
      version: assessmentsApplication.version,
      locale: assessmentsApplication.locale,
      campaignId: assessmentsApplication.campaignId,
      professionalId: assessmentsApplication.professionalId,
      expiresOn: assessmentsApplication.expiresOn,
      completedAt: assessmentsApplication.completedAt,
      createdAt: assessmentsApplication.createdAt,
      resultId: assessmentsResult.id,
      resultState: assessmentsResult.state,
      resultOrigin: assessmentsResult.origin,
      resultValidUntil: assessmentsResult.validUntil,
      ...select,
    }).from(assessmentsApplication)
      .leftJoin(assessmentsResult, and(eq(assessmentsResult.organizationId, assessmentsApplication.organizationId), eq(assessmentsResult.applicationId, assessmentsApplication.id)))
      .where(and(eq(assessmentsApplication.organizationId, ctx.organization.id), eq(assessmentsApplication.personId, personId), where))
      .orderBy(desc(assessmentsApplication.createdAt), asc(assessmentsApplication.id)),
  });
  const names = new Map<Id, LocalizedText>();
  const items: MyApplication[] = [];
  for (const row of rows) {
    if (row.versionId === undefined || row.state === undefined || row.instrumentId === undefined) continue;
    if (!names.has(row.versionId)) names.set(row.versionId, (await findVersion(ctx, row.versionId)).name);
    const result = row.resultId && row.resultState && row.resultOrigin && row.resultValidUntil
      ? { id: row.resultId, state: row.resultState, origin: row.resultOrigin, validUntil: row.resultValidUntil, old: row.resultValidUntil < today }
      : null;
    items.push({
      id: row.id,
      instrumentId: row.instrumentId,
      name: names.get(row.versionId)!,
      state: effectiveState({ state: row.state, expiresOn: row.expiresOn ?? null }, today),
      version: row.version ?? 1,
      locale: row.locale ?? null,
      offered: (row.campaignId ?? null) !== null,
      expiresOn: row.expiresOn ?? null,
      supervised: (row.professionalId ?? null) !== null,
      completedAt: row.completedAt ?? null,
      result,
    });
  }
  return items;
});

// ---------------------------------------------------------------------------------------------
// Campaigns

export interface OfferInput {
  readonly instrumentId: Id;
  readonly personIds: readonly Id[];
  /** The professional who applies a supervised instrument. */
  readonly professionalId?: Id | null;
  readonly id?: Id;
}

export interface CampaignView {
  readonly id: Id;
  readonly instrumentId: Id;
  readonly name: LocalizedText;
  readonly offeredAt: Instant;
  readonly totals: CampaignTotals;
}

async function totalsFor(ctx: OperationContext, campaignId: Id, invited: number): Promise<CampaignTotals> {
  const [completed] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(assessmentsApplication)
    .where(and(
      eq(assessmentsApplication.organizationId, ctx.organization.id),
      eq(assessmentsApplication.campaignId, campaignId),
      inArray(assessmentsApplication.state, ['completed', 'deleted']),
    ));
  return totalsOf(invited, completed?.count ?? 0);
}

/**
 * Offers an available instrument to a list of people (at most 500), each once: someone with an
 * Application of it already open is left out. Every gate is checked for every Person first; one
 * refusal refuses the whole campaign, naming the rule. A supervised instrument needs an active
 * professional.
 */
export const offer = defineCommand('assessments.offer', async (ctx, input: OfferInput): Promise<CampaignView> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const personIds = [...new Set(input.personIds)];
  if (personIds.length === 0 || personIds.length > CAMPAIGN_LIMIT) throw refuse('invalid_input', 'campaign_size', ['personIds'], { limit: CAMPAIGN_LIMIT });
  const instrument = await findInstrument(ctx, input.instrumentId, { lock: true });
  if (instrument.origin === 'external_result') throw refuse('domain_rule_violated', 'external_not_applied');
  const version = await availableVersion(ctx, instrument);
  const professionalId = input.professionalId ?? null;
  const professional = await professionalById(ctx, professionalId);
  if (professionalId !== null && (!professional || !professional.active)) throw refuse('invalid_input', 'professional_unknown', ['professionalId']);
  if (version.conditions.mode === 'supervised' && professional === null) throw refuse('invalid_input', 'professional_required', ['professionalId']);
  const today = assessmentsToday(ctx);
  const known = await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  const invited: Id[] = [];
  for (const personId of personIds) {
    if (!known.has(personId)) throw refuse('invalid_input', 'person_unknown', ['personIds']);
    const refusal = await refusalFor(ctx, { instrumentId: instrument.id, version, personId, locale: null, professionalId, today });
    if (refusal) throw refuse('domain_rule_violated', refusal);
    if ((await openApplications(ctx, personId, instrument.id, today)).length === 0) invited.push(personId);
  }
  if (invited.length === 0) throw refuse('domain_rule_violated', 'nobody_to_offer', ['personIds']);
  const campaignId = input.id ?? newId();
  const offeredAt = ctx.clock.now();
  await ctx.tx.insert(assessmentsCampaign).values({
    id: campaignId,
    organizationId: ctx.organization.id,
    instrumentId: instrument.id,
    instrumentVersionId: version.id,
    professionalId,
    invited: invited.length,
    offeredAt,
    offeredBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.campaign.offered',
    subject: { kind: campaignKind, id: campaignId },
    changes: [{ table: assessmentsCampaign, id: campaignId, fields: [{ column: assessmentsCampaign.invited, to: invited.length }] }],
  });
  const expiresOn = offerExpiresOn(today);
  for (const personId of invited) {
    const id = newId();
    await ctx.tx.insert(assessmentsApplication).values({
      id,
      organizationId: ctx.organization.id,
      personId,
      instrumentId: instrument.id,
      instrumentVersionId: version.id,
      campaignId,
      professionalId,
      state: 'offered',
      offeredAt,
      expiresOn,
    });
    await recordAuditEvent(ctx, {
      action: 'assessments.application.offered',
      subject: { kind: applicationKind, id, personId },
      changes: [{ table: assessmentsApplication, id, fields: [{ column: assessmentsApplication.state, to: 'offered' }] }],
    });
  }
  return { id: campaignId, instrumentId: instrument.id, name: version.name, offeredAt, totals: await totalsFor(ctx, campaignId, invited.length) };
});

/** A campaign's totals: the invited count and completion as a bucket, only for ten or more invited. */
export const campaignTotals = defineQuery('assessments.campaignTotals', async (ctx, input: { campaignId: Id }): Promise<CampaignView> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const [row] = await ctx.tx.select().from(assessmentsCampaign)
    .where(and(eq(assessmentsCampaign.organizationId, ctx.organization.id), eq(assessmentsCampaign.id, input.campaignId)));
  if (!row) throw notFound('assessment_campaign');
  const version = await findVersion(ctx, row.instrumentVersionId);
  return { id: row.id, instrumentId: row.instrumentId, name: version.name, offeredAt: row.offeredAt, totals: await totalsFor(ctx, row.id, row.invited) };
});

/** Every campaign, newest first, each with its totals only. */
export const campaigns = defineQuery('assessments.campaigns', async (ctx, _input: Record<string, never>): Promise<CampaignView[]> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const rows = await ctx.tx.select().from(assessmentsCampaign)
    .where(and(eq(assessmentsCampaign.organizationId, ctx.organization.id), isNotNull(assessmentsCampaign.offeredAt)))
    .orderBy(desc(assessmentsCampaign.offeredAt));
  const views: CampaignView[] = [];
  for (const row of rows) {
    const version = await findVersion(ctx, row.instrumentVersionId);
    views.push({ id: row.id, instrumentId: row.instrumentId, name: version.name, offeredAt: row.offeredAt, totals: await totalsFor(ctx, row.id, row.invited) });
  }
  return views;
});
