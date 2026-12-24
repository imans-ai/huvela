/**
 * Reports and moderation of Feedback: the recipient, or a manager who reads the item, reports it;
 * the report opens a moderation item for holders of `huvela.performance.moderate` whose Grant
 * covers the item's author or recipient. Only that item opens to them, and every read of it is in
 * the access log. The outcomes are `dismissed`, `redacted` (the text is removed and the item stays
 * as a stub) and `withdrawn` (hidden from everyone, as the author's withdrawal); the reporters and
 * the author are told. Nobody moderates an item they wrote or received.
 *
 * - `reportFeedback(ctx, { feedbackId, reason, note? })`: one open report per reporter and item.
 * - `moderate(ctx, { itemId, outcome, reason? })`: `itemId` is the reported Feedback; the outcome
 *   decides every open report of it.
 * - `moderationQueue(ctx, {})`: the reported items the moderator reaches, oldest report first,
 *   each with its reports (reason, note, whether the recipient or a manager reported; never who).
 * - `pendingModeration(ctx)`: the same items without their content, for the Inbox.
 */
import { type SQL, and, asc, eq, inArray, ne, or } from 'drizzle-orm';
import { authorize, linkedPersonOf, population, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import type { Instant } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import { PERFORMANCE_MODERATE, actorLabel, feedbackKind, notFound, refuse, requirePermission } from './common';
import { MODERATION_OUTCOMES, type ModerationOutcome, NOTE_MAX, REPORT_REASONS, type ReportReason } from './domain/visibility';
import {
  type FeedbackItem, type FeedbackRow, auditSubjectOf, authorizeManager, authorizeRecipient, readerToday, viewsOf, writeWithdrawal,
} from './feedback';
import { viewerPerson } from './people';
import { performanceFeedback, performanceFeedbackReport } from './schema';
import { moderatedType } from './signals';

type ReportRow = typeof performanceFeedbackReport.$inferSelect;

const recipientSubject = {
  person: performanceFeedback.recipientPersonId,
  relationship: performanceFeedback.recipientRelationshipId,
  legalEntity: performanceFeedback.legalEntityId,
};
const authorSubject = { person: performanceFeedback.authorPersonId };

function noteOf(value: unknown, field: string): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > NOTE_MAX) throw refuse('invalid_input', 'text_too_long', [field], { max: NOTE_MAX });
  return text.length === 0 ? null : text;
}

/** Reports a Feedback the viewer received, or reads as its recipient's manager today. */
export const reportFeedback = defineCommand('performance.reportFeedback', async (ctx, input: { feedbackId: Id; reason: ReportReason; note?: string | null }): Promise<{ readonly feedbackId: Id; readonly reported: true }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const reporter = await viewerPerson(ctx);
  const [row] = await ctx.tx.select().from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), eq(performanceFeedback.id, input.feedbackId)))
    .for('update');
  if (!row) throw notFound('performance_feedback');
  const reader = await readerToday(ctx, row, reporter);
  if (reader === null) throw notFound('performance_feedback');
  if (reader === 'author') throw refuse('domain_rule_violated', 'own_feedback_report');
  if (row.state !== 'sent') throw refuse('domain_rule_violated', 'not_reportable');
  if (!REPORT_REASONS.includes(input.reason)) throw refuse('invalid_input', 'unknown_reason', ['reason']);
  const note = noteOf(input.note, 'note');
  if (reader === 'recipient') await authorizeRecipient(ctx, row);
  else await authorizeManager(ctx, row);
  const [open] = await ctx.tx.select({ id: performanceFeedbackReport.id }).from(performanceFeedbackReport)
    .where(and(
      eq(performanceFeedbackReport.organizationId, ctx.organization.id),
      eq(performanceFeedbackReport.feedbackId, row.id),
      eq(performanceFeedbackReport.reporterPersonId, reporter),
      eq(performanceFeedbackReport.state, 'open'),
    ));
  if (open) throw refuse('domain_rule_violated', 'already_reported');
  const [report] = await ctx.tx.insert(performanceFeedbackReport).values({
    organizationId: ctx.organization.id,
    feedbackId: row.id,
    reporterPersonId: reporter,
    reason: input.reason,
    note,
    reportedAt: ctx.clock.now(),
  }).returning() as [ReportRow];
  await recordAuditEvent(ctx, {
    action: 'performance.feedback.reported',
    subject: auditSubjectOf(row),
    changes: [{ table: performanceFeedbackReport, id: report.id, fields: [{ column: performanceFeedbackReport.reason, to: input.reason }, performanceFeedbackReport.note] }],
  });
  return { feedbackId: row.id, reported: true };
});

/**
 * The reported Feedback rows among `ids` a moderator's Grant reaches through their author or their
 * recipient, never one the moderator wrote or received. Each read is in the access log.
 */
async function reachedByModerator(ctx: OperationContext, ids: readonly Id[]): Promise<FeedbackRow[]> {
  if (ids.length === 0) return [];
  const moderator = await linkedPersonOf(ctx);
  const found = new Map<Id, FeedbackRow>();
  for (const subject of [recipientSubject, authorSubject]) {
    const rows = await readWithAccess(ctx, {
      capability: PERFORMANCE_MODERATE,
      subjectKind: feedbackKind,
      subject,
      tables: [performanceFeedback],
      fields: { row: ['performance', 'directory'] },
      query: async ({ where, select }) => {
        const selected = await ctx.tx.select({ row: performanceFeedback, ...select }).from(performanceFeedback)
          .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), inArray(performanceFeedback.id, [...ids]), ne(performanceFeedback.state, 'withdrawn'), where));
        return selected.filter(entry => !found.has(entry.row.id))
          .map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
      },
    });
    for (const entry of rows) {
      if (entry.allowedBy.rule !== 'grant' || !entry.row) continue;
      if (moderator !== null && (entry.row.authorPersonId === moderator || entry.row.recipientPersonId === moderator)) continue;
      found.set(entry.row.id, entry.row);
    }
  }
  return [...found.values()];
}

async function openReports(ctx: OperationContext, feedbackIds?: readonly Id[]): Promise<ReportRow[]> {
  const conditions: SQL[] = [eq(performanceFeedbackReport.organizationId, ctx.organization.id), eq(performanceFeedbackReport.state, 'open')];
  if (feedbackIds) conditions.push(inArray(performanceFeedbackReport.feedbackId, [...feedbackIds]));
  return ctx.tx.select().from(performanceFeedbackReport).where(and(...conditions)).orderBy(asc(performanceFeedbackReport.reportedAt), asc(performanceFeedbackReport.id));
}

export interface ModerationResult {
  readonly itemId: Id;
  readonly outcome: ModerationOutcome;
  /** The reports this decision closed. */
  readonly closed: number;
}

/** Decides a reported Feedback: dismiss the reports, redact its text, or withdraw it. */
export const moderate = defineCommand('performance.moderate', async (ctx, input: { itemId: Id; outcome: ModerationOutcome; reason?: string | null }): Promise<ModerationResult> => {
  requirePermission(ctx, PERFORMANCE_MODERATE);
  if (!MODERATION_OUTCOMES.includes(input.outcome)) throw refuse('invalid_input', 'unknown_outcome', ['outcome']);
  const reason = noteOf(input.reason, 'reason');
  const [reached] = await reachedByModerator(ctx, [input.itemId]);
  if (!reached) throw notFound('performance_feedback');
  const [row] = await ctx.tx.select().from(performanceFeedback)
    .where(and(eq(performanceFeedback.organizationId, ctx.organization.id), eq(performanceFeedback.id, input.itemId)))
    .for('update') as [FeedbackRow];
  const reports = await openReports(ctx, [row.id]);
  if (reports.length === 0) throw refuse('domain_rule_violated', 'nothing_to_decide');
  await authorizeModerator(ctx, row);
  const now = ctx.clock.now();
  await ctx.tx.update(performanceFeedbackReport)
    .set({ state: 'decided', outcome: input.outcome, handledBy: actorLabel(ctx), handledAt: now })
    .where(inArray(performanceFeedbackReport.id, reports.map(report => report.id)));
  if (input.outcome === 'redacted') {
    await ctx.tx.update(performanceFeedback)
      .set({ state: 'redacted', body: null, redactedAt: now, version: row.version + 1 })
      .where(eq(performanceFeedback.id, row.id));
  }
  if (input.outcome === 'withdrawn') await writeWithdrawal(ctx, row);
  const stateTo = input.outcome === 'dismissed' ? row.state : input.outcome;
  await recordAuditEvent(ctx, {
    action: `performance.feedback.${input.outcome === 'dismissed' ? 'report_dismissed' : input.outcome}`,
    subject: auditSubjectOf(row),
    ...(reason ? { reason } : {}),
    changes: [
      ...(input.outcome === 'dismissed' ? [] : [{ table: performanceFeedback, id: row.id, fields: [{ column: performanceFeedback.state, from: row.state, to: stateTo }, performanceFeedback.body] }]),
      ...reports.map(report => ({ table: performanceFeedbackReport, id: report.id, fields: [{ column: performanceFeedbackReport.outcome, to: input.outcome }] })),
    ],
  });
  const told = [...new Set([...reports.map(report => report.reporterPersonId), row.authorPersonId])];
  await emit(ctx, {
    type: moderatedType,
    recipients: told.map(personId => ({ personId })),
    subject: { kind: feedbackKind, id: row.id },
    params: { outcome: input.outcome },
    key: `performance.feedback_moderated:${reports[0]!.id}`,
  });
  return { itemId: row.id, outcome: input.outcome, closed: reports.length };
});

/** The moderator's write: a Grant with `huvela.performance.moderate` over the recipient, or else over the author. */
async function authorizeModerator(ctx: CommandContext, row: FeedbackRow): Promise<void> {
  try {
    await authorize(ctx, {
      capability: PERFORMANCE_MODERATE,
      subject: { personId: row.recipientPersonId, relationshipId: row.recipientRelationshipId, legalEntityId: row.legalEntityId },
      classes: ['performance'],
    });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_access')) throw error;
    await authorize(ctx, { capability: PERFORMANCE_MODERATE, subject: { personId: row.authorPersonId }, classes: ['performance'] });
  }
}

export interface ModerationItem {
  readonly itemId: Id;
  /** The reported Feedback, with its text, as the moderator opens it. */
  readonly feedback: Omit<FeedbackItem, 'reader' | 'opened' | 'editable' | 'archived' | 'reportedByViewer'>;
  readonly reports: readonly { readonly id: Id; readonly reason: ReportReason; readonly note: string | null; readonly reportedAt: Instant; readonly by: 'recipient' | 'manager' }[];
  readonly since: Instant;
}

/** The reported items the moderator reaches, oldest report first. */
export const moderationQueue = defineQuery('performance.moderationQueue', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly ModerationItem[] }> => {
  requirePermission(ctx, PERFORMANCE_MODERATE);
  const reports = await openReports(ctx);
  const ids = [...new Set(reports.map(report => report.feedbackId))];
  const rows = await reachedByModerator(ctx, ids);
  const views = new Map((await viewsOf(ctx, rows, null, () => 'manager')).map(view => [view.id, view]));
  const items: ModerationItem[] = [];
  for (const id of ids) {
    const view = views.get(id);
    const row = rows.find(entry => entry.id === id);
    if (!view || !row) continue;
    const own = reports.filter(report => report.feedbackId === id);
    items.push({
      itemId: id,
      feedback: {
        id: view.id,
        version: view.version,
        author: view.author,
        recipient: view.recipient,
        framework: view.framework,
        body: row.state === 'sent' ? row.body : null,
        visibility: view.visibility,
        state: view.state,
        competency: view.competency,
        goalId: view.goalId,
        answersRequest: view.answersRequest,
        sentAt: view.sentAt,
        editedAt: view.editedAt,
      },
      reports: own.map(report => ({
        id: report.id,
        reason: report.reason,
        note: report.note,
        reportedAt: report.reportedAt,
        by: report.reporterPersonId === row.recipientPersonId ? 'recipient' : 'manager',
      })),
      since: own[0]!.reportedAt,
    });
  }
  return { items };
});

/**
 * The reported items waiting for the moderator, without their content (the Inbox counts and lists
 * them without opening them): the population of their Grants, not a read.
 */
export async function pendingModeration(ctx: OperationContext): Promise<readonly { readonly itemId: Id; readonly since: Instant }[]> {
  if (!ctx.can(PERFORMANCE_MODERATE)) return [];
  const moderator = await linkedPersonOf(ctx);
  const byRecipient = await population(ctx, { capability: PERFORMANCE_MODERATE, subject: recipientSubject });
  const byAuthor = await population(ctx, { capability: PERFORMANCE_MODERATE, subject: authorSubject });
  const conditions: SQL[] = [
    eq(performanceFeedbackReport.organizationId, ctx.organization.id),
    eq(performanceFeedbackReport.state, 'open'),
    ne(performanceFeedback.state, 'withdrawn'),
    or(byRecipient, byAuthor)!,
  ];
  if (moderator !== null) conditions.push(ne(performanceFeedback.authorPersonId, moderator), ne(performanceFeedback.recipientPersonId, moderator));
  const rows = await ctx.tx.select({ itemId: performanceFeedbackReport.feedbackId, reportedAt: performanceFeedbackReport.reportedAt }).from(performanceFeedbackReport)
    .innerJoin(performanceFeedback, and(eq(performanceFeedback.organizationId, performanceFeedbackReport.organizationId), eq(performanceFeedback.id, performanceFeedbackReport.feedbackId)))
    .where(and(...conditions))
    .orderBy(asc(performanceFeedbackReport.reportedAt));
  const first = new Map<Id, Instant>();
  for (const row of rows) if (!first.has(row.itemId)) first.set(row.itemId, row.reportedAt);
  return [...first.entries()].map(([itemId, since]) => ({ itemId, since }));
}
