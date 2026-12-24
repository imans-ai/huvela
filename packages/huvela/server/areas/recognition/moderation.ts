/**
 * Reports and moderation: anyone who sees a Recognition may report it; holders of
 * `huvela.recognition.moderate` hide it with a reason, or keep it, within a 72-hour target. A
 * hidden Recognition leaves every screen, its author is told, and its message is disposed of 90
 * days later through the removed-text clock while the moderation fact (reason, who, when) stays.
 *
 * - `report(ctx, { id, reason, note? })`: one open report per reporter and Recognition.
 * - `moderate(ctx, { id, decision: 'hide' | 'keep', reason })`: decides every open report of it; a
 *   moderator may also hide a Recognition nobody reported.
 * - `moderationQueue(ctx, {})`: the Recognitions with open reports, oldest first, each with its due
 *   instant; and those hidden in the last 90 days. Reporters are never named to the moderator.
 */
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { emit } from '../../kernel/notifications';
import { Duration } from '../../kernel/quantities';
import { Instant } from '../../kernel/time';
import { MODERATION_TARGET_HOURS, NOTE_MAX, REMOVED_TEXT_DAYS, REPORT_REASONS, type ReportReason } from './domain/model';
import { notFound, noPermission, notYours, refuse } from './errors';
import { RECOGNITION_MODERATE, RECOGNITION_USE, recognitionKind, recognitionReportKind } from './kinds';
import { afterRemoval } from './recognitions';
import { recognitionRecognition, recognitionReport } from './schema';
import { hiddenType } from './signals';
import { type RecognitionCard, type RecognitionRow, cardOf, findRecognition, recipientsOf, standingsOf } from './standing';

const actorOf = (ctx: CommandContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

export interface ReportInput {
  readonly id: Id;
  readonly reason: ReportReason;
  readonly note?: string | null;
}

/** Records a report by `reporter`, with its audit event; the command and the demo come here. */
export async function writeReport(ctx: CommandContext, row: RecognitionRow, reporter: Id, input: Omit<ReportInput, 'id'>): Promise<Id> {
  if (!REPORT_REASONS.includes(input.reason)) throw refuse('invalid_input', 'unknown_reason', ['reason']);
  const note = input.note?.trim() || null;
  if (note && note.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', ['note'], { max: NOTE_MAX });
  const [open] = await ctx.tx.select({ id: recognitionReport.id }).from(recognitionReport)
    .where(and(
      eq(recognitionReport.organizationId, ctx.organization.id),
      eq(recognitionReport.recognitionId, row.id),
      eq(recognitionReport.reporterPersonId, reporter),
      eq(recognitionReport.state, 'open'),
    ));
  if (open) throw refuse('domain_rule_violated', 'already_reported');
  const [saved] = await ctx.tx.insert(recognitionReport).values({
    organizationId: ctx.organization.id,
    recognitionId: row.id,
    reporterPersonId: reporter,
    reason: input.reason,
    note,
    reportedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recognition.report.opened',
    subject: { kind: recognitionReportKind, id: saved!.id },
    changes: [{ table: recognitionReport, id: saved!.id, fields: [{ column: recognitionReport.reason, to: input.reason }, recognitionReport.note] }],
  });
  return saved!.id;
}

/** Reports a Recognition the viewer sees. */
export const report = defineCommand('recognition.report', async (ctx, input: ReportInput): Promise<{ readonly id: Id; readonly reported: true }> => {
  if (!ctx.can(RECOGNITION_USE)) throw noPermission(RECOGNITION_USE);
  const row = await findRecognition(ctx, input.id);
  if (!row) throw notFound();
  const standings = await standingsOf(ctx, [row]);
  if (!standings.items.get(row.id)!.visible) throw notFound();
  if (!standings.viewer) throw notYours('not_linked');
  await writeReport(ctx, row, standings.viewer, { reason: input.reason, note: input.note ?? null });
  return { id: row.id, reported: true };
});

export interface ModerateInput {
  readonly id: Id;
  readonly decision: 'hide' | 'keep';
  readonly reason: string;
}

export interface ModerationResult {
  readonly id: Id;
  readonly decision: 'hide' | 'keep';
  /** The reports this decision closed. */
  readonly closed: number;
}

/** Hides a Recognition with its reason, or keeps it; with the audit events, the author's notice and the clock. The command and the demo come here. */
export async function writeModeration(ctx: CommandContext, row: RecognitionRow, input: Omit<ModerateInput, 'id'>): Promise<ModerationResult> {
  const reason = input.reason?.trim() ?? '';
  if (reason.length === 0 || reason.length > NOTE_MAX) throw refuse('invalid_input', 'reason_required', ['reason'], { max: NOTE_MAX });
  if (input.decision !== 'hide' && input.decision !== 'keep') throw refuse('invalid_input', 'unknown_decision', ['decision']);
  const now = ctx.clock.now();
  const actor = actorOf(ctx);
  const closed = await ctx.tx.update(recognitionReport)
    .set({ state: 'decided', decision: input.decision === 'hide' ? 'hidden' : 'kept', decidedAt: now, decidedBy: actor })
    .where(and(eq(recognitionReport.organizationId, ctx.organization.id), eq(recognitionReport.recognitionId, row.id), eq(recognitionReport.state, 'open')))
    .returning({ id: recognitionReport.id });
  if (input.decision === 'keep') {
    if (closed.length === 0) throw refuse('domain_rule_violated', 'nothing_to_decide');
    await recordAuditEvent(ctx, {
      action: 'recognition.recognition.kept',
      subject: { kind: recognitionKind, id: row.id },
      reason,
      changes: closed.map(item => ({ table: recognitionReport, id: item.id, fields: [{ column: recognitionReport.decision, to: 'kept' }] })),
    });
    return { id: row.id, decision: 'keep', closed: closed.length };
  }
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'already_removed');
  const [hidden] = await ctx.tx.update(recognitionRecognition)
    .set({ state: 'hidden_by_moderator', removedAt: row.removedAt ?? now, moderationReason: reason, moderatedBy: actor, version: row.version + 1 })
    .where(eq(recognitionRecognition.id, row.id)).returning() as [RecognitionRow];
  await recordAuditEvent(ctx, {
    action: 'recognition.recognition.hidden_by_moderator',
    subject: { kind: recognitionKind, id: row.id, personId: row.authorPersonId },
    reason,
    changes: [
      { table: recognitionRecognition, id: row.id, fields: [{ column: recognitionRecognition.state, from: row.state, to: 'hidden_by_moderator' }, recognitionRecognition.moderationReason] },
      ...closed.map(item => ({ table: recognitionReport, id: item.id, fields: [{ column: recognitionReport.decision, to: 'hidden' }] })),
    ],
  });
  const recipients = await recipientsOf(ctx, [row.id]);
  if (row.removedAt === null) await afterRemoval(ctx, hidden, [row.authorPersonId, ...recipients.map(item => item.personId)]);
  await emit(ctx, { type: hiddenType, recipients: [{ personId: row.authorPersonId }], subject: { kind: recognitionKind, id: row.id, personId: row.authorPersonId }, key: `recognition.hidden:${row.id}` });
  return { id: row.id, decision: 'hide', closed: closed.length };
}

/** A moderator decides a Recognition's reports, or hides one nobody reported. */
export const moderate = defineCommand('recognition.moderate', async (ctx, input: ModerateInput): Promise<ModerationResult> => {
  if (!ctx.can(RECOGNITION_MODERATE)) throw noPermission(RECOGNITION_MODERATE);
  const row = await findRecognition(ctx, input.id, { lock: true });
  if (!row) throw notFound();
  const self = await linkedPersonOf(ctx);
  if (self !== null && self === row.authorPersonId) throw refuse('domain_rule_violated', 'own_recognition');
  return writeModeration(ctx, row, { decision: input.decision, reason: input.reason });
});

export interface ReportedItem {
  /** The Recognition as written, whoever may see it. */
  readonly recognition: RecognitionCard;
  readonly reasons: readonly { readonly reason: ReportReason; readonly note: string | null; readonly reportedAt: Instant }[];
  /** The first open report plus 72 hours. */
  readonly dueAt: Instant;
  readonly overdue: boolean;
}

export interface HiddenItem {
  readonly id: Id;
  readonly reason: string | null;
  readonly hiddenAt: Instant | null;
  /** `null` once the message was disposed of. */
  readonly message: string | null;
}

export interface ModerationQueue {
  readonly reported: readonly ReportedItem[];
  readonly hidden: readonly HiddenItem[];
}

/** What waits for a moderator, oldest report first, and what was hidden in the last 90 days. */
export const moderationQueue = defineQuery('recognition.moderationQueue', async (ctx, _input: Record<string, never>): Promise<ModerationQueue> => {
  if (!ctx.can(RECOGNITION_MODERATE)) throw noPermission(RECOGNITION_MODERATE);
  const now = ctx.clock.now();
  const open = await ctx.tx.select().from(recognitionReport)
    .where(and(eq(recognitionReport.organizationId, ctx.organization.id), eq(recognitionReport.state, 'open')))
    .orderBy(asc(recognitionReport.reportedAt), asc(recognitionReport.id));
  const ids = [...new Set(open.map(item => item.recognitionId))];
  const rows = ids.length === 0
    ? []
    : await ctx.tx.select().from(recognitionRecognition)
        .where(and(eq(recognitionRecognition.organizationId, ctx.organization.id), inArray(recognitionRecognition.id, ids)));
  const standings = await standingsOf(ctx, rows, { veil: false });
  const reported: ReportedItem[] = [];
  for (const id of ids) {
    const standing = standings.items.get(id);
    if (!standing) continue;
    const reports = open.filter(item => item.recognitionId === id);
    const dueAt = Instant.plus(reports[0]!.reportedAt, Duration.hours(MODERATION_TARGET_HOURS));
    reported.push({
      recognition: cardOf(standings, standing),
      reasons: reports.map(item => ({ reason: item.reason, note: item.note, reportedAt: item.reportedAt })),
      dueAt,
      overdue: Instant.isAfter(now, dueAt),
    });
  }
  const since = Instant.minus(now, Duration.hours(24 * REMOVED_TEXT_DAYS));
  const hiddenRows = await ctx.tx.select().from(recognitionRecognition)
    .where(and(
      eq(recognitionRecognition.organizationId, ctx.organization.id),
      eq(recognitionRecognition.state, 'hidden_by_moderator'),
      gte(recognitionRecognition.removedAt, since),
    ))
    .orderBy(desc(recognitionRecognition.removedAt));
  return {
    reported,
    hidden: hiddenRows.map(row => ({ id: row.id, reason: row.moderationReason, hiddenAt: row.removedAt, message: row.message })),
  };
});
