/**
 * Results and Result Shares (ADR 0133).
 *
 * A result is Data Class `performance` and has exactly three read paths, each through the access
 * module: the Person themself (the self rule only, `selfOnly`), the recipient of an active Result
 * Share (the Involvement Rule `assessments.result_share`), and the professional of a supervised
 * Application (`assessments.result_professional`). No Grant, Data Class or Host Role opens one: a
 * row the access module allowed under any other rule is dropped here, and nothing else in the area
 * returns a score.
 *
 * - `myResult`: the factor lines, the four fixed statements' facts, the Person's own answers, their
 *   shares with every view, the Feedback Sessions held and their reflection.
 * - `deleteMyResult`: discards the response in the engine, empties the result to a stub without
 *   scores (the re-take interval survives it), ends every share and deletes the reflection.
 * - `share` (to one named Person or to "my manager", 90 days by default, 365 at most, never beyond
 *   the result's validity; never to a hiring team, a recruiter acting on a Candidacy or a
 *   Candidacy), `revokeShare`, `sharedWithMe`, `sharedResult` (each view recorded and shown to the
 *   Person). A share to "my manager" is checked against today's manager on every read, and ended by
 *   `endChangedManagerShares` when the people area publishes a management change.
 * - `resultLink`: where a development plan links to, rendered only to the Person or through a share;
 *   no score is ever copied out. `saveReflection`: the Person's own text.
 * - `recordExternalResult`: a result obtained elsewhere, as a report Document and a summary text with
 *   no number; by the Person, or by a professional who is not their manager.
 */
import { and, asc, eq, gt, inArray, isNull, isNotNull } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { type AnswerValue, collectionResponses, discardResponse } from '../../kernel/questionnaire';
import type { Instant, LocalDate } from '../../kernel/time';
import { activeProfessionalOf, viewerPerson } from './actors';
import { findApplication } from './applications';
import { findInstrument, findVersion, textIn } from './catalogue';
import { type ShareState, isOld, recipientAllowed, shareState, shareWindow, validUntil } from './domain/lifecycle';
import { positionOnLine, thirdOf } from './domain/scoring';
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_USE, PROFESSIONAL_RESULT_RULE, SHARE_RULE, actorLabel, applicationKind, assessmentsToday, notFound, refuse, requirePermission,
  resultKind, shareKind,
} from './kinds';
import {
  type FeedbackMode, type LocalizedText, type ResultOrigin, type ResultState, type ShareEndReason, type StoredScore, assessmentsApplication,
  assessmentsClassification, assessmentsFeedbackSession, assessmentsReflection, assessmentsResult, assessmentsShare, assessmentsShareView,
} from './schema';

type ResultRow = typeof assessmentsResult.$inferSelect;
type ShareRow = typeof assessmentsShare.$inferSelect;

/** The longest reflection or summary a Person writes. */
export const TEXT_LIMIT = 5000;

/** How a result is being read: by its Person, through a share, or by the professional of its Application. */
export type ResultReader = 'self' | 'share' | 'professional';

const READERS: Readonly<Record<Exclude<ResultReader, 'self'>, { capability: typeof ASSESSMENTS_USE; rule: string }>> = {
  share: { capability: ASSESSMENTS_USE, rule: SHARE_RULE },
  professional: { capability: ASSESSMENTS_APPLY, rule: PROFESSIONAL_RESULT_RULE },
};

/** A result as its three readers receive it: every column but who recorded it. */
export type ResultRead = Omit<ResultRow, 'recordedBy' | 'organizationId' | 'createdAt'>;

/** A result's row with its scores, read through the access module under one of the three paths only. */
export async function readResult(ctx: OperationContext, resultId: Id, reader: ResultReader): Promise<ResultRead | null> {
  const path = reader === 'self' ? null : READERS[reader];
  const rows = await readWithAccess(ctx, {
    capability: path?.capability ?? ASSESSMENTS_USE,
    subjectKind: resultKind,
    subject: { person: assessmentsResult.personId, record: assessmentsResult.id },
    tables: assessmentsResult,
    selfOnly: path === null,
    query: async ({ where, select }) => ctx.tx.select({
      id: assessmentsResult.id,
      applicationId: assessmentsResult.applicationId,
      personId: assessmentsResult.personId,
      instrumentId: assessmentsResult.instrumentId,
      instrumentVersionId: assessmentsResult.instrumentVersionId,
      origin: assessmentsResult.origin,
      state: assessmentsResult.state,
      scores: assessmentsResult.scores,
      scoringVersion: assessmentsResult.scoringVersion,
      locale: assessmentsResult.locale,
      completedOn: assessmentsResult.completedOn,
      validUntil: assessmentsResult.validUntil,
      summary: assessmentsResult.summary,
      reportDocumentId: assessmentsResult.reportDocumentId,
      deletedAt: assessmentsResult.deletedAt,
      version: assessmentsResult.version,
      ...select,
    }).from(assessmentsResult)
      .where(and(eq(assessmentsResult.organizationId, ctx.organization.id), eq(assessmentsResult.id, resultId), where)),
  });
  const [row] = rows;
  if (!row) return null;
  // Only the path asked for opens a result: a row a Grant reached is never one of them.
  if (path !== null && row.accessInvolvement?.rule !== path.rule) return null;
  if (row.accessHidden.length > 0) return null;
  const { accessHidden: _hidden, accessInvolvement: _involvement, ...read } = row;
  return read as ResultRead;
}

/** One factor as a line between two poles, with the sentence of its third. */
export interface FactorLine {
  readonly code: string;
  readonly name: LocalizedText;
  readonly lowPole: LocalizedText;
  readonly highPole: LocalizedText;
  readonly score: number;
  /** From 0 (the low pole) to 1. */
  readonly position: number;
  readonly sentence: LocalizedText;
}

/** What every view of a result carries: the lines, the dates, the disclaimer and the statements' facts. */
export interface ResultFacts {
  readonly id: Id;
  readonly origin: ResultOrigin;
  readonly state: ResultState;
  readonly name: LocalizedText;
  readonly credit: LocalizedText;
  readonly disclaimer: LocalizedText;
  readonly completedOn: LocalDate;
  readonly validUntil: LocalDate;
  readonly old: boolean;
  /** A supervised Application: the professional who applied it sees it too. */
  readonly supervised: boolean;
  /** "Not a psychological test" is said only where no classification calls it one. */
  readonly notATest: boolean;
  readonly factors: readonly FactorLine[];
  /** An external result's summary text (no number), and its report Document. */
  readonly summary: string | null;
  readonly reportDocumentId: Id | null;
}

async function factsOf(ctx: OperationContext, row: ResultRead): Promise<ResultFacts> {
  const version = await findVersion(ctx, row.instrumentVersionId);
  const application = await findApplication(ctx, row.applicationId);
  const scores = new Map((row.scores ?? []).map((item: StoredScore) => [item.factor, item.score]));
  const factors: FactorLine[] = [];
  for (const factor of version.factors) {
    const score = scores.get(factor.code);
    if (score === undefined) continue;
    factors.push({
      code: factor.code,
      name: factor.name,
      lowPole: factor.lowPole,
      highPole: factor.highPole,
      score,
      position: positionOnLine(score),
      sentence: factor.sentences[thirdOf(score)],
    });
  }
  const tests = await ctx.tx.select({ id: assessmentsClassification.id }).from(assessmentsClassification)
    .where(and(
      eq(assessmentsClassification.organizationId, ctx.organization.id),
      eq(assessmentsClassification.instrumentId, row.instrumentId),
      eq(assessmentsClassification.status, 'psychological_test'),
    ))
    .limit(1);
  return {
    id: row.id,
    origin: row.origin,
    state: row.state,
    name: version.name,
    credit: version.credit,
    disclaimer: version.disclaimer,
    completedOn: row.completedOn,
    validUntil: row.validUntil,
    old: isOld(row.validUntil, assessmentsToday(ctx)),
    supervised: application.professionalId !== null,
    notATest: tests.length === 0,
    factors,
    summary: row.summary,
    reportDocumentId: row.reportDocumentId,
  };
}

// ---------------------------------------------------------------------------------------------
// Shares: rows and the manager check

async function sharesOf(ctx: OperationContext, resultId: Id): Promise<ShareRow[]> {
  return ctx.tx.select().from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, ctx.organization.id), eq(assessmentsShare.resultId, resultId)))
    .orderBy(asc(assessmentsShare.createdAt));
}

const stateOf = (share: ShareRow, today: LocalDate): ShareState => shareState({ expiresOn: share.expiresOn, endReason: share.endReason }, today);

/** For a share to "my manager": whether its recipient is still the manager of that relationship today. */
async function stillManager(ctx: OperationContext, share: ShareRow, today: LocalDate): Promise<boolean> {
  if (share.managerOfRelationshipId === null) return true;
  const manager = await people(ctx).managerOf(ctx, { relationshipId: share.managerOfRelationshipId, on: today });
  if (manager.relationshipId === null) return false;
  const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
  return facts?.personId === share.recipientPersonId;
}

/** Ends a share now, with its reason, and records why. */
async function endShare(ctx: CommandContext, share: ShareRow, reason: ShareEndReason): Promise<void> {
  await ctx.tx.update(assessmentsShare)
    .set({ endedAt: ctx.clock.now(), endReason: reason, version: share.version + 1 })
    .where(eq(assessmentsShare.id, share.id));
  await recordAuditEvent(ctx, {
    action: 'assessments.share.ended',
    subject: { kind: shareKind, id: share.id, personId: share.personId },
    changes: [{ table: assessmentsShare, id: share.id, fields: [{ column: assessmentsShare.endReason, to: reason }] }],
  });
}

// ---------------------------------------------------------------------------------------------
// The Person's own result

export interface ShareView {
  readonly id: Id;
  readonly recipientName: string;
  readonly toManager: boolean;
  readonly startsOn: LocalDate;
  readonly expiresOn: LocalDate;
  readonly state: ShareState;
  readonly version: number;
  /** Every view through the share, oldest first. */
  readonly views: readonly Instant[];
}

export interface MyResultView extends ResultFacts {
  readonly applicationId: Id;
  readonly version: number;
  readonly locale: string | null;
  /** The Person's own answers, in the order asked, with the point they chose. */
  readonly answers: readonly { readonly id: string; readonly text: string; readonly answer: string | null }[];
  readonly shares: readonly ShareView[];
  readonly feedbackSessions: readonly { readonly heldOn: LocalDate; readonly mode: FeedbackMode }[];
  readonly reflection: { readonly text: string; readonly version: number } | null;
}

async function ownResultRow(ctx: OperationContext, resultId: Id): Promise<ResultRead> {
  const row = await readResult(ctx, resultId, 'self');
  if (!row) throw notFound('assessment_result');
  return row;
}

/** One of the viewer's results; anyone else's is "not found". */
export const myResult = defineQuery('assessments.myResult', async (ctx, input: { resultId: Id }): Promise<MyResultView> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownResultRow(ctx, input.resultId);
  const facts = await factsOf(ctx, row);
  const application = await findApplication(ctx, row.applicationId);
  const version = await findVersion(ctx, row.instrumentVersionId);
  const locale = row.locale ?? 'en';
  let answers: MyResultView['answers'] = [];
  if (row.state !== 'deleted' && row.origin === 'computed' && application.collectionId !== null && version.definition) {
    const [response] = await collectionResponses(ctx, {
      collectionId: application.collectionId,
      about: { kind: applicationKind, id: application.id },
      reader: { capability: ASSESSMENTS_USE, subject: { personId: row.personId } },
    });
    const given: Readonly<Record<string, AnswerValue>> = response?.answers ?? {};
    const labels = version.definition.scaleLabels;
    answers = version.definition.items.map((item) => {
      const value = given[item.id];
      const label = typeof value === 'number' ? labels[value - 1] : undefined;
      return { id: item.id, text: textIn(item.text, locale), answer: label ? textIn(label, locale) : null };
    });
  }
  const today = assessmentsToday(ctx);
  const shareRows = await sharesOf(ctx, row.id);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(shareRows.map(share => share.recipientPersonId))], purpose: 'everyday' });
  const views = shareRows.length === 0
    ? []
    : await ctx.tx.select({ shareId: assessmentsShareView.shareId, viewedAt: assessmentsShareView.viewedAt }).from(assessmentsShareView)
        .where(and(eq(assessmentsShareView.organizationId, ctx.organization.id), inArray(assessmentsShareView.shareId, shareRows.map(share => share.id))))
        .orderBy(asc(assessmentsShareView.viewedAt));
  const sessions = await ctx.tx.select({ heldOn: assessmentsFeedbackSession.heldOn, mode: assessmentsFeedbackSession.mode }).from(assessmentsFeedbackSession)
    .where(and(eq(assessmentsFeedbackSession.organizationId, ctx.organization.id), eq(assessmentsFeedbackSession.applicationId, application.id)))
    .orderBy(asc(assessmentsFeedbackSession.heldOn));
  const [reflection] = await ctx.tx.select({ text: assessmentsReflection.text, version: assessmentsReflection.version }).from(assessmentsReflection)
    .where(and(eq(assessmentsReflection.organizationId, ctx.organization.id), eq(assessmentsReflection.resultId, row.id)));
  return {
    ...facts,
    applicationId: application.id,
    version: row.version,
    locale: row.locale,
    answers,
    shares: shareRows.map(share => ({
      id: share.id,
      recipientName: names.get(share.recipientPersonId) ?? '',
      toManager: share.managerOfRelationshipId !== null,
      startsOn: share.startsOn,
      expiresOn: share.expiresOn,
      state: facts.old && stateOf(share, today) === 'active' ? 'expired' : stateOf(share, today),
      version: share.version,
      views: views.filter(view => view.shareId === share.id).map(view => view.viewedAt),
    })),
    feedbackSessions: sessions,
    reflection: reflection ?? null,
  };
});

/** The self rule's check before a Person writes about their own result. */
async function authorizeSelf(ctx: OperationContext, personId: Id): Promise<void> {
  await authorize(ctx, { capability: ASSESSMENTS_USE, subject: { personId }, classes: ['performance'], selfOnly: true });
}

/**
 * Deletes one of the viewer's results: the engine discards the response, the result keeps a stub
 * without scores, summary or report (its dates stay, so the re-take interval survives), every share
 * ends and the reflection is deleted. Send the result's version last read.
 */
export const deleteMyResult = defineCommand('assessments.deleteMyResult', async (ctx, input: { resultId: Id }): Promise<{ readonly resultId: Id; readonly state: ResultState }> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownResultRow(ctx, input.resultId);
  ctx.expectVersion(row.version);
  await authorizeSelf(ctx, row.personId);
  if (row.state === 'deleted') throw refuse('domain_rule_violated', 'result_deleted');
  const application = await findApplication(ctx, row.applicationId, { lock: true });
  if (row.origin === 'computed' && application.collectionId !== null) {
    await discardResponse(ctx, {
      collectionId: application.collectionId,
      personId: row.personId,
      about: { kind: applicationKind, id: application.id },
      reason: 'The Person deleted their assessment result',
    });
  }
  await ctx.tx.update(assessmentsResult)
    .set({ state: 'deleted', scores: null, summary: null, reportDocumentId: null, deletedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(assessmentsResult.id, row.id));
  await ctx.tx.update(assessmentsApplication)
    .set({ state: 'deleted', version: application.version + 1 })
    .where(eq(assessmentsApplication.id, application.id));
  const today = assessmentsToday(ctx);
  for (const share of await sharesOf(ctx, row.id)) {
    if (stateOf(share, today) === 'active') await endShare(ctx, share, 'result_deleted');
  }
  await ctx.tx.delete(assessmentsReflection)
    .where(and(eq(assessmentsReflection.organizationId, ctx.organization.id), eq(assessmentsReflection.resultId, row.id)));
  // The stub: who and when, never a score.
  await recordAuditEvent(ctx, {
    action: 'assessments.result.deleted',
    subject: { kind: resultKind, id: row.id, personId: row.personId },
    changes: [{
      table: assessmentsResult,
      id: row.id,
      fields: [{ column: assessmentsResult.state, from: row.state, to: 'deleted' }, assessmentsResult.scores, assessmentsResult.summary],
    }],
  });
  return { resultId: row.id, state: 'deleted' };
});

// ---------------------------------------------------------------------------------------------
// Sharing

export interface ShareInput {
  readonly resultId: Id;
  /** `person` (with `personId`) or `manager`; any other recipient is refused. */
  readonly recipient: { readonly kind: string; readonly personId?: Id | null };
  /** 90 by default, 365 at most. */
  readonly days?: number | null;
  readonly id?: Id;
}

/** The viewer's manager today, through their relationships in force: the manager's Person and the relationship they manage. */
async function managerOfViewer(ctx: OperationContext, personId: Id, today: LocalDate): Promise<{ personId: Id; relationshipId: Id } | null> {
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on: today })) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: relationship.relationshipId, on: today });
    if (manager.relationshipId === null) continue;
    const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (facts && facts.personId !== personId) return { personId: facts.personId, relationshipId: relationship.relationshipId };
  }
  return null;
}

/**
 * Shares one of the viewer's available results with one named Person, or with their manager today,
 * for `days`. Never with a hiring team, a recruiter acting on a Candidacy or a Candidacy, nor with
 * oneself; one active share per recipient.
 */
export const share = defineCommand('assessments.share', async (ctx, input: ShareInput): Promise<ShareView> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const kind = input.recipient?.kind;
  if (typeof kind !== 'string' || !recipientAllowed(kind)) throw refuse('domain_rule_violated', 'recipient_refused', ['recipient']);
  const row = await ownResultRow(ctx, input.resultId);
  await authorizeSelf(ctx, row.personId);
  if (row.state !== 'available') throw refuse('domain_rule_violated', row.state === 'deleted' ? 'result_deleted' : 'result_awaiting_feedback');
  const today = assessmentsToday(ctx);
  const span = shareWindow({ today, days: input.days ?? null, validUntil: row.validUntil });
  if ('refused' in span) throw refuse(span.refused === 'share_days' ? 'invalid_input' : 'domain_rule_violated', span.refused, span.refused === 'share_days' ? ['days'] : null);
  let recipientPersonId: Id;
  let managerOfRelationshipId: Id | null = null;
  if (kind === 'manager') {
    const manager = await managerOfViewer(ctx, row.personId, today);
    if (!manager) throw refuse('domain_rule_violated', 'no_manager', ['recipient']);
    recipientPersonId = manager.personId;
    managerOfRelationshipId = manager.relationshipId;
  }
  else {
    if (!input.recipient.personId) throw refuse('invalid_input', 'recipient_required', ['recipient', 'personId']);
    recipientPersonId = input.recipient.personId;
    const known = await people(ctx).displayNames(ctx, { personIds: [recipientPersonId], purpose: 'everyday' });
    if (!known.has(recipientPersonId)) throw refuse('invalid_input', 'person_unknown', ['recipient', 'personId']);
  }
  if (recipientPersonId === row.personId) throw refuse('invalid_input', 'share_with_self', ['recipient']);
  const existing = (await sharesOf(ctx, row.id)).find(item => item.recipientPersonId === recipientPersonId && stateOf(item, today) === 'active');
  if (existing) throw refuse('domain_rule_violated', 'already_shared', ['recipient']);
  const id = input.id ?? newId();
  const [created] = await ctx.tx.insert(assessmentsShare).values({
    id,
    organizationId: ctx.organization.id,
    resultId: row.id,
    personId: row.personId,
    recipientPersonId,
    managerOfRelationshipId,
    startsOn: span.startsOn,
    expiresOn: span.expiresOn,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assessments.share.given',
    subject: { kind: shareKind, id, personId: row.personId },
    changes: [{ table: assessmentsShare, id, fields: [assessmentsShare.recipientPersonId, { column: assessmentsShare.expiresOn, to: span.expiresOn }] }],
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [recipientPersonId], purpose: 'everyday' });
  return {
    id,
    recipientName: names.get(recipientPersonId) ?? '',
    toManager: managerOfRelationshipId !== null,
    startsOn: created!.startsOn,
    expiresOn: created!.expiresOn,
    state: 'active',
    version: created!.version,
    views: [],
  };
});

/** Ends one of the viewer's active shares at once. */
export const revokeShare = defineCommand('assessments.revokeShare', async (ctx, input: { shareId: Id }): Promise<{ readonly shareId: Id; readonly state: ShareState }> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await viewerPerson(ctx);
  const [row] = await ctx.tx.select().from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, ctx.organization.id), eq(assessmentsShare.id, input.shareId), eq(assessmentsShare.personId, personId)))
    .for('update');
  if (!row) throw notFound('assessment_share');
  ctx.expectVersion(row.version);
  await authorizeSelf(ctx, personId);
  if (stateOf(row, assessmentsToday(ctx)) !== 'active') throw refuse('domain_rule_violated', 'share_not_active');
  await endShare(ctx, row, 'revoked');
  return { shareId: row.id, state: 'revoked' };
});

/** A share to the viewer that opens its result today: active, the result available and in validity, a manager share still the manager's. */
async function openShareToViewer(ctx: OperationContext, row: ShareRow, today: LocalDate): Promise<boolean> {
  if (stateOf(row, today) !== 'active') return false;
  return stillManager(ctx, row, today);
}

export interface SharedWithMe {
  readonly shareId: Id;
  readonly sharerName: string;
  readonly name: LocalizedText;
  readonly completedOn: LocalDate;
  readonly expiresOn: LocalDate;
  readonly toManager: boolean;
}

/** The results shared with the viewer that are open today, by the day their share ends. */
export const sharedWithMe = defineQuery('assessments.sharedWithMe', async (ctx, _input: Record<string, never>): Promise<SharedWithMe[]> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await viewerPerson(ctx);
  const today = assessmentsToday(ctx);
  const rows = await ctx.tx.select({ share: assessmentsShare, result: assessmentsResult }).from(assessmentsShare)
    .innerJoin(assessmentsResult, and(eq(assessmentsResult.organizationId, assessmentsShare.organizationId), eq(assessmentsResult.id, assessmentsShare.resultId)))
    .where(and(
      eq(assessmentsShare.organizationId, ctx.organization.id),
      eq(assessmentsShare.recipientPersonId, personId),
      isNull(assessmentsShare.endedAt),
      gt(assessmentsShare.expiresOn, today),
      eq(assessmentsResult.state, 'available'),
    ))
    .orderBy(asc(assessmentsShare.expiresOn));
  const open: typeof rows = [];
  for (const row of rows) {
    if (isOld(row.result.validUntil, today) || !(await openShareToViewer(ctx, row.share, today))) continue;
    open.push(row);
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(open.map(row => row.share.personId))], purpose: 'everyday' });
  const items: SharedWithMe[] = [];
  for (const row of open) {
    items.push({
      shareId: row.share.id,
      sharerName: names.get(row.share.personId) ?? '',
      name: (await findVersion(ctx, row.result.instrumentVersionId)).name,
      completedOn: row.result.completedOn,
      expiresOn: row.share.expiresOn,
      toManager: row.share.managerOfRelationshipId !== null,
    });
  }
  return items;
});

export interface SharedResultView extends ResultFacts {
  readonly shareId: Id;
  readonly sharerName: string;
  readonly expiresOn: LocalDate;
}

/**
 * A result shared with the viewer, read-only, through its active share: the factor lines and the
 * statements, never the answers or the reflection. Every view is recorded and shown to the Person.
 */
export const sharedResult = defineCommand('assessments.sharedResult', async (ctx, input: { shareId: Id }): Promise<SharedResultView> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw notFound('assessment_share');
  const today = assessmentsToday(ctx);
  const [row] = await ctx.tx.select().from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, ctx.organization.id), eq(assessmentsShare.id, input.shareId), eq(assessmentsShare.recipientPersonId, personId)));
  if (!row || !(await openShareToViewer(ctx, row, today))) throw notFound('assessment_share');
  const result = await readResult(ctx, row.resultId, 'share');
  if (!result || result.state !== 'available' || isOld(result.validUntil, today)) throw notFound('assessment_share');
  const viewId = newId();
  await ctx.tx.insert(assessmentsShareView).values({ id: viewId, organizationId: ctx.organization.id, shareId: row.id, viewedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'assessments.share.viewed',
    subject: { kind: shareKind, id: row.id, personId: row.personId },
    changes: [{ table: assessmentsShareView, id: viewId, fields: [assessmentsShareView.viewedAt] }],
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' });
  return { ...(await factsOf(ctx, result)), summary: null, reportDocumentId: null, shareId: row.id, sharerName: names.get(row.personId) ?? '', expiresOn: row.expiresOn };
});

/**
 * Ends every share to "my manager" whose recipient is no longer the manager today. Run by the
 * subscription to `people.management.changed.v1` (the read checks today's manager anyway); inside
 * the caller's command. Returns how many ended.
 */
export async function endChangedManagerShares(ctx: CommandContext): Promise<number> {
  const today = assessmentsToday(ctx);
  const rows = await ctx.tx.select().from(assessmentsShare)
    .where(and(
      eq(assessmentsShare.organizationId, ctx.organization.id),
      isNotNull(assessmentsShare.managerOfRelationshipId),
      isNull(assessmentsShare.endedAt),
      gt(assessmentsShare.expiresOn, today),
    ));
  let ended = 0;
  for (const row of rows) {
    if (await stillManager(ctx, row, today)) continue;
    await endShare(ctx, row, 'manager_changed');
    ended += 1;
  }
  return ended;
}

// ---------------------------------------------------------------------------------------------
// Links and reflections

export interface ResultLink {
  readonly resultId: Id;
  /** Where the result opens for the viewer, or `null` when it does not open for them. */
  readonly to: string | null;
}

/**
 * What a development plan stores and renders: a link that opens the result for its Person, or
 * through an active share for its recipient; for anyone else it opens nothing. No score leaves this
 * module.
 */
export const resultLink = defineQuery('assessments.resultLink', async (ctx, input: { resultId: Id }): Promise<ResultLink> => {
  const own = ctx.can(ASSESSMENTS_USE) ? await readResult(ctx, input.resultId, 'self') : null;
  if (own && own.state !== 'deleted') return { resultId: input.resultId, to: `/huvela/me/assessments/${own.applicationId}` };
  if (!ctx.can(ASSESSMENTS_USE)) return { resultId: input.resultId, to: null };
  const personId = await viewerPerson(ctx).catch(() => null);
  if (personId === null) return { resultId: input.resultId, to: null };
  const today = assessmentsToday(ctx);
  const rows = await ctx.tx.select().from(assessmentsShare)
    .where(and(eq(assessmentsShare.organizationId, ctx.organization.id), eq(assessmentsShare.resultId, input.resultId), eq(assessmentsShare.recipientPersonId, personId)));
  for (const row of rows) {
    if (await openShareToViewer(ctx, row, today)) return { resultId: input.resultId, to: `/huvela/me/assessments/shared?share=${row.id}` };
  }
  return { resultId: input.resultId, to: null };
});

/** Saves the viewer's reflection on one of their results (send its version last read, when it exists). */
export const saveReflection = defineCommand('assessments.saveReflection', async (ctx, input: { resultId: Id; text: string }): Promise<{ readonly resultId: Id; readonly version: number }> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const row = await ownResultRow(ctx, input.resultId);
  await authorizeSelf(ctx, row.personId);
  if (row.state === 'deleted') throw refuse('domain_rule_violated', 'result_deleted');
  const text = (input.text ?? '').trim();
  if (text === '' || text.length > TEXT_LIMIT) throw refuse('invalid_input', 'text_length', ['text'], { max: TEXT_LIMIT });
  const [current] = await ctx.tx.select().from(assessmentsReflection)
    .where(and(eq(assessmentsReflection.organizationId, ctx.organization.id), eq(assessmentsReflection.resultId, row.id)))
    .for('update');
  let id: Id;
  let version: number;
  if (current) {
    ctx.expectVersion(current.version);
    id = current.id;
    version = current.version + 1;
    await ctx.tx.update(assessmentsReflection).set({ text, savedAt: ctx.clock.now(), version }).where(eq(assessmentsReflection.id, current.id));
  }
  else {
    ctx.expectVersion(0);
    id = newId();
    version = 1;
    await ctx.tx.insert(assessmentsReflection).values({ id, organizationId: ctx.organization.id, resultId: row.id, personId: row.personId, text, savedAt: ctx.clock.now() });
  }
  await recordAuditEvent(ctx, {
    action: 'assessments.reflection.saved',
    subject: { kind: resultKind, id: row.id, personId: row.personId },
    changes: [{ table: assessmentsReflection, id, fields: [assessmentsReflection.text] }],
  });
  return { resultId: row.id, version };
});

// ---------------------------------------------------------------------------------------------
// External results

export interface ExternalResultInput {
  readonly instrumentId: Id;
  /** The Person it is about; the viewer when left out. */
  readonly personId?: Id | null;
  readonly completedOn: LocalDate;
  readonly summary: string;
  /** The report, a Document already stored. */
  readonly reportDocumentId?: Id | null;
}

/** Whether the actor manages any relationship of the Person today. */
async function actorManages(ctx: OperationContext, personId: Id, today: LocalDate): Promise<boolean> {
  const actor = await viewerPerson(ctx).catch(() => null);
  if (actor === null) return false;
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on: today })) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: relationship.relationshipId, on: today });
    if (manager.relationshipId === null) continue;
    const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (facts?.personId === actor) return true;
  }
  return false;
}

/**
 * Records a result obtained elsewhere, for an `external_result` instrument: a summary text and a
 * report Document, never a number. By the Person themself, or by a registered professional (holding
 * `huvela.assessments.apply`) who then reads it as the Application's professional; never by the
 * Person's manager. Visible only to the Person, their shares and that professional.
 */
export const recordExternalResult = defineCommand('assessments.recordExternalResult', async (ctx, input: ExternalResultInput): Promise<{ readonly resultId: Id; readonly applicationId: Id }> => {
  const instrument = await findInstrument(ctx, input.instrumentId);
  if (instrument.origin !== 'external_result') throw refuse('domain_rule_violated', 'not_external');
  if (instrument.state !== 'available' || instrument.availableVersionId === null) throw refuse('domain_rule_violated', 'instrument_not_available');
  const today = assessmentsToday(ctx);
  const viewer = await viewerPerson(ctx).catch(() => null);
  const personId = input.personId ?? viewer;
  if (personId === null) throw refuse('no_access', 'not_linked');
  let professionalId: Id | null = null;
  if (personId === viewer) {
    requirePermission(ctx, ASSESSMENTS_USE);
    await authorizeSelf(ctx, personId);
  }
  else {
    requirePermission(ctx, ASSESSMENTS_APPLY);
    const professional = await activeProfessionalOf(ctx);
    if (!professional) throw refuse('no_access', 'professional_only');
    if (await actorManages(ctx, personId, today)) throw refuse('no_access', 'manager_cannot_record');
    const known = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
    if (!known.has(personId)) throw refuse('invalid_input', 'person_unknown', ['personId']);
    professionalId = professional.id;
  }
  const summary = (input.summary ?? '').trim();
  if (summary === '' || summary.length > TEXT_LIMIT) throw refuse('invalid_input', 'text_length', ['summary'], { max: TEXT_LIMIT });
  if (input.completedOn > today) throw refuse('invalid_input', 'date_in_future', ['completedOn']);
  const version = await findVersion(ctx, instrument.availableVersionId);
  const applicationId = newId();
  const resultId = newId();
  await ctx.tx.insert(assessmentsApplication).values({
    id: applicationId,
    organizationId: ctx.organization.id,
    personId,
    instrumentId: instrument.id,
    instrumentVersionId: version.id,
    professionalId,
    state: 'completed',
    completedAt: ctx.clock.now(),
  });
  await ctx.tx.insert(assessmentsResult).values({
    id: resultId,
    organizationId: ctx.organization.id,
    applicationId,
    personId,
    instrumentId: instrument.id,
    instrumentVersionId: version.id,
    origin: 'external',
    state: 'available',
    completedOn: input.completedOn,
    validUntil: validUntil(input.completedOn, version.validityMonths),
    summary,
    reportDocumentId: input.reportDocumentId ?? null,
    recordedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.result.external_recorded',
    subject: { kind: resultKind, id: resultId, personId },
    changes: [
      { table: assessmentsResult, id: resultId, fields: [assessmentsResult.summary, assessmentsResult.reportDocumentId] },
      { table: assessmentsApplication, id: applicationId, fields: [{ column: assessmentsApplication.state, to: 'completed' }] },
    ],
  });
  return { resultId, applicationId };
});
