/**
 * Content Reports and moderation cases (ADR 0143), post-moderation with one appeal and no AI.
 *
 * - `report(ctx, { target, reason, note?, shareWithEthics? })`: anyone who can see a post, an
 *   announcement, a comment or an attachment (not their own) reports it once, with a reason. One case per target
 *   gathers its reports. "My image or my personal data" and "someone else's health or private
 *   matter" hide a post or a comment at once and are decided first; three distinct reporters who,
 *   in a Space spanning several units, do not all belong to one, hide it pending review. Neither
 *   safeguard applies to official announcements themselves; immediate hiding applies to their attachments. A report of harassment answers the ethics
 *   channel's state, so the reporter is told it exists and that a Content Report is not it.
 * - `decide(ctx, { caseId, outcome, reason? })`: by a holder of `huvela.intranet.moderate` who is
 *   not a party (the author, a reporter). First outcomes: dismiss (restores it), hide (while it is
 *   reviewed), remove (with a reason shown in place and to the author), lock comments. An appealed
 *   case takes `uphold` or `reverse`, from someone who is not the remover, not a reporter, not the
 *   author and not the line manager of the author or of a reporter.
 * - `appeal(ctx, { caseId, text })`: the author, once, after a removal.
 * - `handOverToEthics(ctx, { caseId })`: through governance's intake, with the case as the record
 *   and the reporter's identity only if a reporter agreed. Refused while there is no intake or the
 *   channel is not receiving; the case then shows the channel's address.
 * - Reads: `moderationQueue(ctx, { view?, spaceId? })` (urgent first; no reporter is named) and
 *   `moderationCase(ctx, { id })` (the reporters are named to the moderators deciding, never to the
 *   author).
 * - `holdForReview(ctx, target, why)`: what a post or comment held by the word list opens.
 *
 * Cases are decided by the holders of `huvela.intranet.moderate`; a Community's `moderator` role
 * does not give that. The reporter's identity is never in an audit event.
 */
import { and, asc, desc, eq, exists, inArray, ne, or } from 'drizzle-orm';
import { linkedPersonOf, profileHolders } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type ReadLink, readLinks } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { declarations, trackItem } from '../../../kernel/privacy';
import type { Instant } from '../../../kernel/time';
import { excerptOf } from '../publications/domain/model';
import { INTRANET_MODERATE, INTRANET_VIEW, intranetToday } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { intranetPublication } from '../publications/schema';
import { readerOf } from '../publications/visibility';
import { type ModerationTargetRef, type Target, type TargetRef, resolveTarget, seesTarget, setTargetModeration, targetText } from '../interactions/targets';
import { findSpace } from '../spaces/spaces';
import { attachmentIsClear } from './attachment-state';
import {
  APPEAL_OUTCOMES, type CaseParties, type CaseState, ETHICS_REASONS, FIRST_OUTCOMES, type HoldReason, IMMEDIATE_REASONS, NOTE_MAX, type Outcome, REASON_MAX,
  type QueueFilter, type ReportReason, type DecisionRefusal, appealRefusal, decisionRefusal, effectOf, isReportReason, retentionField, safeguardsApply, thresholdReached,
} from './domain/model';
import { noPermission, notAllowed, notFound, refuse } from './errors';
import { COMMUNITY_MODERATOR_PROFILE, MODERATION_ACTIVITY, moderationCaseKind } from './kinds';
import { type EthicsChannelState, ethicsIntake } from './ports';
import { type RestrictionView, actorUserOf, currentRestrictions } from './restrictions';
import { intranetContentReport, intranetEthicsHandover, intranetModerationCase, intranetModerationDecision, intranetPublishingRestriction } from './schema';
import { appealDecidedType, caseClock, contentRemovedType, moderationQueueType, reportDecidedType } from './signals';

export type CaseRow = typeof intranetModerationCase.$inferSelect;
type ReportRow = typeof intranetContentReport.$inferSelect;

const subjectOf = (row: Pick<CaseRow, 'id'>) => ({ kind: moderationCaseKind, id: row.id });
const resolveCaseTarget = (ctx: OperationContext, row: CaseRow) => resolveTarget(ctx, { kind: row.targetKind, id: row.targetId }, { publicationId: row.publicationId });

// ---------------------------------------------------------------------------------------------
// Cases

async function caseOfTarget(ctx: OperationContext, ref: ModerationTargetRef): Promise<CaseRow | null> {
  const [row] = await ctx.tx.select().from(intranetModerationCase).where(and(
    eq(intranetModerationCase.organizationId, ctx.organization.id),
    eq(intranetModerationCase.targetKind, ref.kind),
    eq(intranetModerationCase.targetId, ref.id),
  )).for('update');
  return row ?? null;
}

/** Whether a target has a moderation case: a post or comment its author deletes then stays with moderation. */
export async function hasCase(ctx: OperationContext, ref: TargetRef): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: intranetModerationCase.id }).from(intranetModerationCase).where(and(
    eq(intranetModerationCase.organizationId, ctx.organization.id),
    eq(intranetModerationCase.targetKind, ref.kind),
    eq(intranetModerationCase.targetId, ref.id),
  ));
  return row !== undefined;
}

async function findCase(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CaseRow> {
  const query = ctx.tx.select().from(intranetModerationCase).where(and(eq(intranetModerationCase.organizationId, ctx.organization.id), eq(intranetModerationCase.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('moderation_case');
  return row;
}

/** Opens the target's case, or reopens a decided one for a new report; the existing open one otherwise. */
async function openCase(ctx: CommandContext, target: Target, values: { heldBy?: HoldReason | null; urgent?: boolean }): Promise<CaseRow> {
  const existing = await caseOfTarget(ctx, target.ref);
  if (target.ref.kind === 'attachment' && existing && !attachmentIsClear(existing.attachmentModeration)) throw notFound('target');
  const now = ctx.clock.now();
  if (!existing) {
    const [row] = await ctx.tx.insert(intranetModerationCase).values({
      organizationId: ctx.organization.id,
      targetKind: target.ref.kind,
      targetId: target.ref.id,
      publicationId: target.publication.id,
      spaceId: target.space.id,
      heldBy: values.heldBy ?? null,
      urgent: values.urgent ?? false,
      openedAt: now,
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'intranet.moderation_case.opened',
      subject: subjectOf(row!),
      changes: [{ table: intranetModerationCase, id: row!.id, fields: [{ column: intranetModerationCase.targetKind, to: target.ref.kind }, { column: intranetModerationCase.heldBy, to: row!.heldBy }] }],
    });
    return row!;
  }
  const reopen = (existing.state === 'decided' && existing.outcome !== 'remove')
    || (target.ref.kind === 'attachment' && existing.state === 'closed' && existing.outcome === 'reverse');
  const heldBy = values.heldBy ?? existing.heldBy;
  const urgent = existing.urgent || (values.urgent ?? false);
  if (!reopen && heldBy === existing.heldBy && urgent === existing.urgent) return existing;
  const [row] = await ctx.tx.update(intranetModerationCase)
    .set({ heldBy, urgent, ...(reopen ? { state: 'open' as CaseState, openedAt: now } : {}), version: existing.version + 1 })
    .where(eq(intranetModerationCase.id, existing.id)).returning();
  if (reopen) {
    await recordAuditEvent(ctx, {
      action: 'intranet.moderation_case.reopened',
      subject: subjectOf(existing),
      changes: [{ table: intranetModerationCase, id: existing.id, fields: [{ column: intranetModerationCase.state, from: existing.state, to: 'open' }] }],
    });
    if (target.ref.kind === 'attachment') await trackCase(ctx, row!);
  }
  return row!;
}

/**
 * Who moderates a target: the holders of the community moderator and administrator profiles whose
 * Grant covers the Legal Entity of its author (an Organization-wide Grant covers every one).
 */
async function moderators(ctx: OperationContext, row: CaseRow): Promise<{ userId: string }[]> {
  const target = await resolveCaseTarget(ctx, row);
  const legalEntityId = await legalEntityOf(ctx, target.authorPersonId);
  if (!legalEntityId) return [];
  const subjects = [{ legalEntityId }];
  const holders = [
    ...await profileHolders(ctx, { profile: COMMUNITY_MODERATOR_PROFILE, subjects }),
    ...await profileHolders(ctx, { profile: 'administrator', subjects }),
  ];
  return [...new Set(holders.map(holder => holder.userId))].map(userId => ({ userId }));
}

async function tellModerators(ctx: CommandContext, row: CaseRow, why: HoldReason | 'appeal'): Promise<void> {
  const recipients = await moderators(ctx, row);
  if (recipients.length === 0) return;
  await emit(ctx, { type: moderationQueueType, recipients, subject: subjectOf(row), params: { why }, key: `intranet.queue:${row.id}:${why}:${row.version}` });
}

/** A post or comment the word list held: its case, with the moderators told. */
export async function holdForReview(ctx: CommandContext, target: Target, why: HoldReason): Promise<CaseRow> {
  const row = await openCase(ctx, target, { heldBy: why });
  await tellModerators(ctx, row, why);
  return row;
}

// ---------------------------------------------------------------------------------------------
// The ethics channel

/** The Legal Entity a person works for today, for the channel's status. */
async function legalEntityOf(ctx: OperationContext, personId: Id | null): Promise<Id | null> {
  if (!personId) return null;
  const [facts] = await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [personId] });
  return facts?.legalEntityId ?? null;
}

/** The ethics channel's state for a person, or `null` while governance's intake is absent. */
async function channelFor(ctx: OperationContext, personId: Id | null): Promise<EthicsChannelState | null> {
  const intake = ethicsIntake();
  const legalEntityId = await legalEntityOf(ctx, personId);
  if (!intake || !legalEntityId) return null;
  return intake.status(ctx, { legalEntityId });
}

// ---------------------------------------------------------------------------------------------
// Reporting

export interface ReportInput {
  readonly target: ModerationTargetRef;
  readonly reason: ReportReason;
  readonly note?: string | null;
  /** The reporter agrees that their identity reaches the ethics channel if the case is handed over. */
  readonly shareWithEthics?: boolean;
}

export interface ReportResult {
  readonly caseId: Id;
  /** The item is hidden pending review. */
  readonly hidden: boolean;
  /** For a report of harassment: the ethics channel exists and how to reach it; `null` otherwise. */
  readonly ethics: { readonly channel: EthicsChannelState | null } | null;
}

/** The units the reporters work in today, one per reporter (`null` when unknown). */
async function reporterUnits(ctx: OperationContext, reporterIds: readonly Id[]): Promise<(string | null)[]> {
  const facts = await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [...reporterIds] });
  return reporterIds.map((personId) => {
    const own = facts.find(item => item.personId === personId);
    return own && typeof own.unitId === 'string' ? own.unitId : null;
  });
}

/** Records a report by `reporter` and applies the safeguards; the command and the demo come here. */
export async function writeReport(ctx: CommandContext, reporter: Id, input: ReportInput): Promise<ReportResult> {
  if (!isReportReason(input.reason)) throw refuse('invalid_input', 'unknown_reason', ['reason']);
  const note = input.note?.trim() || null;
  if (note && note.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', ['note'], { max: NOTE_MAX });
  const target = await resolveTarget(ctx, input.target, { lockAttachment: true });
  if (target.space.kind === 'welcome' || target.space.kind === 'representatives_board') throw notFound('target');
  const subject = await readerOf(ctx);
  if (subject.personId !== reporter || !await seesTarget(ctx, subject, target)) throw notFound('target');
  if (target.authorPersonId === reporter) throw refuse('domain_rule_violated', 'own_content');
  const immediate = IMMEDIATE_REASONS.includes(input.reason);
  let row = await openCase(ctx, target, { urgent: immediate });
  const [already] = await ctx.tx.select({ id: intranetContentReport.id }).from(intranetContentReport)
    .where(and(eq(intranetContentReport.organizationId, ctx.organization.id), eq(intranetContentReport.caseId, row.id), eq(intranetContentReport.reporterPersonId, reporter)));
  if (already) throw refuse('domain_rule_violated', 'already_reported');
  const [saved] = await ctx.tx.insert(intranetContentReport).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    reporterPersonId: reporter,
    reason: input.reason,
    note,
    shareWithEthics: input.shareWithEthics === true,
    reportedAt: ctx.clock.now(),
  }).returning({ id: intranetContentReport.id });
  await recordAuditEvent(ctx, {
    action: 'intranet.content.reported',
    subject: subjectOf(row),
    reason: input.reason,
    changes: [{ table: intranetContentReport, id: saved!.id, fields: [intranetContentReport.reason] }],
  });

  // Official announcement attachments have the immediate safeguard only.
  let hidden = target.moderation !== 'clear';
  const safeguards = safeguardsApply({ publicationKind: target.publication.kind, spaceKind: target.space.kind });
  const immediateAttachment = target.ref.kind === 'attachment' && target.publication.kind === 'announcement';
  if (!hidden && (safeguards || (immediate && immediateAttachment))) {
    const why: HoldReason | null = immediate
      ? 'immediate'
      : thresholdReached({ reporterUnits: await reporterUnits(ctx, (await reportsOf(ctx, row.id)).map(report => report.reporterPersonId)), spansSeveralUnits: target.space.boundUnitId === null })
        ? 'threshold'
        : null;
    if (why) {
      const attachment = target.ref.kind === 'attachment';
      if (!attachment) await setTargetModeration(ctx, target, 'hidden_under_review');
      const [updated] = await ctx.tx.update(intranetModerationCase).set({ heldBy: why, ...(attachment ? { attachmentModeration: 'hidden_under_review' } : {}), version: row.version + 1 })
        .where(eq(intranetModerationCase.id, row.id)).returning();
      row = updated!;
      await recordAuditEvent(ctx, {
        action: 'intranet.content.hidden_pending_review',
        subject: subjectOf(row),
        reason: why,
        changes: [{ table: intranetModerationCase, id: row.id, fields: [{ column: intranetModerationCase.heldBy, to: why }, ...(attachment ? [{ column: intranetModerationCase.attachmentModeration, to: 'hidden_under_review' }] : [])] }],
      });
      await tellModerators(ctx, row, why);
      hidden = true;
    }
  }
  const ethics = ETHICS_REASONS.includes(input.reason) ? { channel: await channelFor(ctx, reporter) } : null;
  return { caseId: row.id, hidden, ethics };
}

export const report = defineCommand('intranet.report', async (ctx, input: ReportInput): Promise<ReportResult> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const reporter = await linkedPersonOf(ctx);
  if (reporter === null) throw notAllowed('no_person');
  return writeReport(ctx, reporter, input);
});

async function reportsOf(ctx: OperationContext, caseId: Id): Promise<ReportRow[]> {
  return ctx.tx.select().from(intranetContentReport)
    .where(and(eq(intranetContentReport.organizationId, ctx.organization.id), eq(intranetContentReport.caseId, caseId)))
    .orderBy(asc(intranetContentReport.reportedAt));
}

// ---------------------------------------------------------------------------------------------
// Deciding

/** The Persons who manage a person's relationships today. */
async function managersOf(ctx: OperationContext, personId: Id): Promise<Id[]> {
  const on = intranetToday(ctx);
  const found: Id[] = [];
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on })) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: relationship.relationshipId, on });
    if (!manager.relationshipId) continue;
    const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (facts && !found.includes(facts.personId)) found.push(facts.personId);
  }
  return found;
}

async function partiesOf(ctx: OperationContext, row: CaseRow, target: Target): Promise<CaseParties> {
  const reporters = [...new Set((await reportsOf(ctx, row.id)).map(item => item.reporterPersonId))];
  const line: Id[] = [];
  for (const personId of [target.authorPersonId, ...reporters]) {
    if (personId) line.push(...await managersOf(ctx, personId));
  }
  const decisions = await decisionsOf(ctx, row.id);
  const remover = [...decisions].reverse().find(item => item.stage === 'first' && item.outcome === 'remove');
  return { authorPersonId: target.authorPersonId, reporterPersonIds: reporters, linePersonIds: [...new Set(line)], removerPersonId: remover?.decidedByPersonId ?? null };
}

async function decisionsOf(ctx: OperationContext, caseId: Id) {
  return ctx.tx.select().from(intranetModerationDecision)
    .where(and(eq(intranetModerationDecision.organizationId, ctx.organization.id), eq(intranetModerationDecision.caseId, caseId)))
    .orderBy(asc(intranetModerationDecision.decidedAt));
}

const clockDeclared = (): boolean => declarations().some(entry => entry.declaration.activity === MODERATION_ACTIVITY);

/** Starts or moves the case's retention clock after a decision, an appeal, a restriction or a hand-over. */
export async function trackCase(ctx: CommandContext, row: CaseRow): Promise<void> {
  if (!clockDeclared()) return;
  const [restriction] = await ctx.tx.select({ id: intranetPublishingRestriction.id }).from(intranetPublishingRestriction)
    .where(and(eq(intranetPublishingRestriction.organizationId, ctx.organization.id), eq(intranetPublishingRestriction.caseId, row.id)));
  const [handover] = await ctx.tx.select({ id: intranetEthicsHandover.id }).from(intranetEthicsHandover)
    .where(and(eq(intranetEthicsHandover.organizationId, ctx.organization.id), eq(intranetEthicsHandover.caseId, row.id)));
  const attachmentPending = row.targetKind === 'attachment' && (row.state === 'open' || row.state === 'appealed');
  const field = attachmentPending ? null : retentionField({ outcome: row.outcome, appealed: row.appealedAt !== null, restricted: restriction !== undefined, handedOver: handover !== undefined });
  if (field === null && !attachmentPending) return;
  const on = intranetToday(ctx);
  const reporters = (await reportsOf(ctx, row.id)).map(item => item.reporterPersonId);
  await trackItem(ctx, {
    clock: caseClock,
    item: subjectOf(row),
    personIds: reporters,
    fields: { dismissed: field === 'dismissed' ? on : null, upheld: field === 'upheld' ? on : null, escalated: field === 'escalated' ? on : null },
  });
}

export interface DecideInput {
  readonly caseId: Id;
  readonly outcome: Outcome;
  readonly reason?: string | null;
}

/** Decides a case under the moderator's authority, with its audit event; the command and the demo come here. */
export async function writeDecision(ctx: CommandContext, input: DecideInput): Promise<CaseRow> {
  const row = await findCase(ctx, input.caseId, { lock: true });
  if (!await mayOpenCase(ctx, row)) throw notFound('moderation_case');
  ctx.expectVersion(row.version);
  const target = await resolveCaseTarget(ctx, row);
  if (row.targetKind === 'attachment' && !target.attachment) throw notFound('target');
  const reason = input.reason?.trim() || null;
  if (reason && reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_too_long', ['reason'], { max: REASON_MAX });
  const decider = await linkedPersonOf(ctx);
  const refusal = decisionRefusal({ state: row.state, outcome: input.outcome, reason, decider, parties: await partiesOf(ctx, row, target) });
  if (refusal === 'party_to_case' || refusal === 'appeal_decider_excluded') throw notAllowed(refusal);
  if (refusal) throw refuse(refusal === 'reason_required' ? 'invalid_input' : 'domain_rule_violated', refusal, refusal === 'reason_required' ? ['reason'] : ['outcome']);
  if (input.outcome === 'lock_comments' && target.ref.kind !== 'publication') throw refuse('invalid_input', 'outcome_not_for_target', ['outcome']);
  const effect = effectOf(input.outcome);
  const attachment = row.targetKind === 'attachment';
  if (effect.moderation && !attachment) await setTargetModeration(ctx, target, effect.moderation);
  if (effect.lockComments) {
    await ctx.tx.update(intranetPublication).set({ commentPolicy: 'closed', version: target.publication.version + 1 })
      .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, target.publication.id)));
  }
  const now = ctx.clock.now();
  const stage = row.state === 'appealed' ? 'appeal' : 'first';
  const [decision] = await ctx.tx.insert(intranetModerationDecision).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    stage,
    outcome: input.outcome,
    reason,
    decidedByUserId: actorUserOf(ctx),
    decidedByPersonId: decider,
    decidedAt: now,
  }).returning({ id: intranetModerationDecision.id });
  const [updated] = await ctx.tx.update(intranetModerationCase).set({
    state: effect.state,
    outcome: input.outcome,
    outcomeReason: reason,
    ...(attachment ? { attachmentModeration: effect.moderation } : {}),
    decidedAt: now,
    ...(effect.state === 'closed' ? { closedAt: now } : {}),
    version: row.version + 1,
  }).where(eq(intranetModerationCase.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: stage === 'appeal' ? 'intranet.moderation_case.appeal_decided' : 'intranet.moderation_case.decided',
    subject: subjectOf(row),
    reason: input.outcome,
    changes: [
      { table: intranetModerationCase, id: row.id, fields: [{ column: intranetModerationCase.state, from: row.state, to: effect.state }, { column: intranetModerationCase.outcome, from: row.outcome, to: input.outcome }, ...(attachment ? [{ column: intranetModerationCase.attachmentModeration, from: row.attachmentModeration, to: effect.moderation }] : [])] },
      { table: intranetModerationDecision, id: decision!.id, fields: [intranetModerationDecision.outcome] },
    ],
  });
  await tellAfterDecision(ctx, updated!, target, input.outcome, reason);
  await trackCase(ctx, updated!);
  return updated!;
}

async function tellAfterDecision(ctx: CommandContext, row: CaseRow, target: Target, outcome: Outcome, reason: string | null): Promise<void> {
  const author = target.authorPersonId;
  if ((APPEAL_OUTCOMES as readonly string[]).includes(outcome)) {
    if (author) await emit(ctx, { type: appealDecidedType, recipients: [{ personId: author }], subject: subjectOf(row), params: { outcome }, key: `intranet.appeal:${row.id}` });
    return;
  }
  if (outcome === 'hide') return;
  if (outcome === 'remove' && author) {
    await emit(ctx, {
      type: contentRemovedType,
      recipients: [{ personId: author }],
      subject: subjectOf(row),
      params: { reason: excerptOf(reason ?? '', 180), publicationId: target.publication.id },
      key: `intranet.removed:${row.id}:${row.version}`,
    });
  }
  const reporters = [...new Set((await reportsOf(ctx, row.id)).map(item => item.reporterPersonId))];
  if (reporters.length > 0) {
    await emit(ctx, {
      type: reportDecidedType,
      recipients: reporters.map(personId => ({ personId })),
      subject: subjectOf(row),
      params: { outcome: outcome === 'dismiss' ? 'kept' : 'acted' },
      key: `intranet.report_decided:${row.id}:${row.version}`,
    });
  }
}

export const decide = defineCommand('intranet.decide', async (ctx, input: DecideInput): Promise<CaseView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const row = await writeDecision(ctx, input);
  return caseView(ctx, row);
});

// ---------------------------------------------------------------------------------------------
// Appealing

/** The author's appeal, with its audit event; the command and the demo come here. */
export async function writeAppeal(ctx: CommandContext, input: { caseId: Id; text: string }): Promise<CaseRow> {
  const row = await findCase(ctx, input.caseId, { lock: true });
  ctx.expectVersion(row.version);
  const target = await resolveCaseTarget(ctx, row);
  if (row.targetKind === 'attachment' && !target.attachment) throw notFound('target');
  const personId = await linkedPersonOf(ctx);
  const refusal = appealRefusal({ state: row.state, outcome: row.outcome, appealedBefore: row.appealedAt !== null, isAuthor: personId !== null && personId === target.authorPersonId });
  if (refusal === 'not_author') throw notFound('moderation_case');
  if (refusal) throw refuse('domain_rule_violated', refusal);
  const text = input.text.trim();
  if (text.length === 0) throw refuse('invalid_input', 'appeal_text_required', ['text']);
  if (text.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', ['text'], { max: NOTE_MAX });
  const [updated] = await ctx.tx.update(intranetModerationCase)
    .set({ state: 'appealed', appealText: text, appealedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(intranetModerationCase.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.moderation_case.appealed',
    subject: subjectOf(row),
    changes: [{ table: intranetModerationCase, id: row.id, fields: [{ column: intranetModerationCase.state, from: row.state, to: 'appealed' }] }],
  });
  await tellModerators(ctx, updated!, 'appeal');
  await trackCase(ctx, updated!);
  return updated!;
}

/** What the author sees of a decision on their content, and whether they may still appeal. */
export interface AuthorCaseView {
  readonly caseId: Id;
  readonly state: CaseState;
  readonly outcome: Outcome | null;
  readonly reason: string | null;
  readonly canAppeal: boolean;
  readonly appealed: boolean;
  readonly version: number;
}

export const appeal = defineCommand('intranet.appeal', async (ctx, input: { caseId: Id; text: string }): Promise<AuthorCaseView> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  return authorView(await writeAppeal(ctx, input));
});

const authorView = (row: CaseRow): AuthorCaseView => ({
  caseId: row.id,
  state: row.state,
  outcome: row.outcome,
  reason: row.outcome === 'remove' || row.outcome === 'uphold' ? row.outcomeReason : null,
  canAppeal: appealRefusal({ state: row.state, outcome: row.outcome, appealedBefore: row.appealedAt !== null, isAuthor: true }) === null,
  appealed: row.appealedAt !== null,
  version: row.version,
});

/** The decision on the author's own targets they may see: the removal reason shown in place, by target id. */
export async function authorCases(ctx: OperationContext, personId: Id | null, refs: readonly ModerationTargetRef[]): Promise<Map<Id, AuthorCaseView>> {
  const found = new Map<Id, AuthorCaseView>();
  if (!personId || refs.length === 0) return found;
  const rows = await ctx.tx.select().from(intranetModerationCase).where(and(
    eq(intranetModerationCase.organizationId, ctx.organization.id),
    inArray(intranetModerationCase.targetId, refs.map(ref => ref.id)),
  ));
  const wanted = new Set(refs.map(ref => `${ref.kind}:${ref.id}`));
  for (const row of rows) {
    if (!wanted.has(`${row.targetKind}:${row.targetId}`)) continue;
    if (row.outcome === 'remove' || row.outcome === 'uphold' || row.outcome === 'reverse' || row.state === 'appealed') found.set(row.targetId, authorView(row));
  }
  return found;
}

/** The removal reasons of removed targets, shown in place to everyone who sees the thread, by target id. */
export async function removalReasons(ctx: OperationContext, refs: readonly TargetRef[]): Promise<Map<Id, string | null>> {
  const found = new Map<Id, string | null>();
  if (refs.length === 0) return found;
  const rows = await ctx.tx.select({ targetId: intranetModerationCase.targetId, outcome: intranetModerationCase.outcome, reason: intranetModerationCase.outcomeReason })
    .from(intranetModerationCase)
    .where(and(eq(intranetModerationCase.organizationId, ctx.organization.id), inArray(intranetModerationCase.targetId, refs.map(ref => ref.id))));
  for (const row of rows) {
    if (row.outcome === 'remove' || row.outcome === 'uphold') found.set(row.targetId, row.reason);
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// Handing over to the ethics channel

export const handOverToEthics = defineCommand('intranet.handOverToEthics', async (ctx, input: { caseId: Id }): Promise<CaseView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const row = await findCase(ctx, input.caseId, { lock: true });
  ctx.expectVersion(row.version);
  const [done] = await ctx.tx.select({ id: intranetEthicsHandover.id }).from(intranetEthicsHandover)
    .where(and(eq(intranetEthicsHandover.organizationId, ctx.organization.id), eq(intranetEthicsHandover.caseId, row.id)));
  if (done) throw refuse('domain_rule_violated', 'already_handed_over');
  const intake = ethicsIntake();
  if (!intake) throw refuse('domain_rule_violated', 'ethics_intake_unavailable');
  const reports = await reportsOf(ctx, row.id);
  const consenting = reports.find(item => item.shareWithEthics) ?? null;
  const target = await resolveCaseTarget(ctx, row);
  const channel = await channelFor(ctx, consenting?.reporterPersonId ?? target.authorPersonId ?? await linkedPersonOf(ctx));
  if (channel !== null && !channel.receiving) throw refuse('domain_rule_violated', 'ethics_channel_not_receiving');
  const { referralId } = await intake.refer(ctx, {
    ref: subjectOf(row),
    shareReporter: consenting !== null,
    reporterPersonId: consenting?.reporterPersonId ?? null,
  });
  const [saved] = await ctx.tx.insert(intranetEthicsHandover).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    referralId,
    reporterShared: consenting !== null,
    handedOverByUserId: actorUserOf(ctx),
    handedOverAt: ctx.clock.now(),
  }).returning({ id: intranetEthicsHandover.id });
  const [updated] = await ctx.tx.update(intranetModerationCase).set({ version: row.version + 1 }).where(eq(intranetModerationCase.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.moderation_case.handed_to_ethics',
    subject: subjectOf(row),
    changes: [{ table: intranetEthicsHandover, id: saved!.id, fields: [intranetEthicsHandover.referralId] }],
  });
  await trackCase(ctx, updated!);
  return caseView(ctx, updated!);
});

// ---------------------------------------------------------------------------------------------
// Reading

export interface QueueItem {
  readonly id: Id;
  readonly target: { readonly kind: ModerationTargetRef['kind']; readonly id: Id; readonly publicationId: Id; readonly publicationKind: string };
  readonly space: { readonly id: Id; readonly name: string; readonly builtIn: boolean };
  readonly excerpt: string;
  readonly author: PersonLabel | null;
  readonly state: CaseState;
  readonly heldBy: HoldReason | null;
  readonly urgent: boolean;
  readonly reports: number;
  /** The reasons given, each once; never who gave them. */
  readonly reasons: readonly ReportReason[];
  readonly outcome: Outcome | null;
  readonly openedAt: Instant;
  readonly appealedAt: Instant | null;
  readonly version: number;
}

export interface QueueView {
  readonly items: readonly QueueItem[];
  /** Proposed, active and recently ended Publishing Restrictions. */
  readonly restrictions: readonly RestrictionView[];
}

async function queueItems(ctx: OperationContext, rows: readonly CaseRow[]): Promise<QueueItem[]> {
  const items: QueueItem[] = [];
  const reports = rows.length > 0
    ? await ctx.tx.select({ caseId: intranetContentReport.caseId, reason: intranetContentReport.reason }).from(intranetContentReport)
        .where(and(eq(intranetContentReport.organizationId, ctx.organization.id), inArray(intranetContentReport.caseId, rows.map(row => row.id))))
    : [];
  const targets: Target[] = [];
  for (const row of rows) targets.push(await resolveCaseTarget(ctx, row));
  const labels = await personLabels(ctx, targets.map(target => target.authorPersonId).filter((id): id is Id => id !== null));
  for (const [index, row] of rows.entries()) {
    const target = targets[index]!;
    const own = reports.filter(item => item.caseId === row.id);
    items.push({
      id: row.id,
      target: { kind: row.targetKind, id: row.targetId, publicationId: row.publicationId, publicationKind: target.publication.kind },
      space: { id: target.space.id, name: target.space.name, builtIn: target.space.kind === 'company' },
      excerpt: excerptOf(await targetText(ctx, target), 200),
      author: target.authorPersonId ? labels.get(target.authorPersonId) ?? null : null,
      state: row.state,
      heldBy: row.heldBy,
      urgent: row.urgent,
      reports: own.length,
      reasons: [...new Set(own.map(item => item.reason))],
      outcome: row.outcome,
      openedAt: row.openedAt,
      appealedAt: row.appealedAt,
      version: row.version,
    });
  }
  return items;
}

/** The ordinary queue must never open a closed Community for a non-member. */
async function mayOpenCase(ctx: OperationContext, row: CaseRow): Promise<boolean> {
  const space = await findSpace(ctx, row.spaceId);
  if (space.joinMode !== 'closed') return true;
  const { spaceFacts } = await import('../publications/visibility');
  return (await spaceFacts(ctx, await readerOf(ctx), space)).member;
}

const STATE_ORDER: Readonly<Record<CaseState, number>> = { appealed: 0, open: 1, decided: 2, closed: 3 };
const PENDING_STATES: CaseState[] = ['open', 'appealed'];
const DECIDED_STATES: CaseState[] = ['decided', 'closed'];

/** The queue (`pending`: open and appealed cases, urgent first; `decided`: the last decided ones). */
export const moderationQueue = defineQuery('intranet.moderationQueue', async (ctx, input: { view?: QueueFilter | null; spaceId?: Id | null }): Promise<QueueView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const pending = (input.view ?? 'pending') === 'pending';
  const rows = await ctx.tx.select().from(intranetModerationCase).where(and(
    eq(intranetModerationCase.organizationId, ctx.organization.id),
    inArray(intranetModerationCase.state, pending ? PENDING_STATES : DECIDED_STATES),
    // The parent's own retention or erasure can remove the entire thread before the case expires.
    or(ne(intranetModerationCase.targetKind, 'attachment'), exists(ctx.tx.select({ id: intranetPublication.id }).from(intranetPublication).where(and(
      eq(intranetPublication.organizationId, intranetModerationCase.organizationId),
      eq(intranetPublication.id, intranetModerationCase.publicationId),
    )))),
    input.spaceId ? eq(intranetModerationCase.spaceId, input.spaceId) : undefined,
  )).orderBy(pending ? asc(intranetModerationCase.openedAt) : desc(intranetModerationCase.decidedAt)).limit(100);
  const ordered = pending
    ? [...rows].sort((a, b) => Number(b.urgent) - Number(a.urgent) || STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.openedAt.localeCompare(b.openedAt))
    : rows;
  const allowed = await Promise.all(ordered.map(row => mayOpenCase(ctx, row)));
  return { items: await queueItems(ctx, ordered.filter((_, index) => allowed[index])), restrictions: await currentRestrictions(ctx) };
});

export interface CaseReportView {
  readonly reporter: PersonLabel;
  readonly reason: ReportReason;
  readonly note: string | null;
  readonly shareWithEthics: boolean;
  readonly reportedAt: Instant;
}

export interface CaseDecisionView {
  readonly stage: 'first' | 'appeal';
  readonly outcome: Outcome;
  readonly reason: string | null;
  readonly decidedBy: string | null;
  readonly decidedAt: Instant;
}

export interface CaseView extends QueueItem {
  /** The target's text as last written, also when hidden or removed. */
  readonly text: string;
  /** Short-lived access to the evidence, only if the moderator can also read the parent. */
  readonly attachmentLink: ReadLink | null;
  readonly reportsMade: readonly CaseReportView[];
  readonly decisions: readonly CaseDecisionView[];
  readonly outcomeReason: string | null;
  readonly appealText: string | null;
  readonly handover: { readonly at: Instant; readonly reporterShared: boolean } | null;
  /** The ethics channel: `null` while governance's intake is absent. */
  readonly ethics: EthicsChannelState | null;
  /** A reason of the reports points to the ethics channel. */
  readonly ethicsSuggested: boolean;
  /** What the viewer may decide here, and why not when nothing. */
  readonly outcomes: readonly Outcome[];
  readonly blocked: DecisionRefusal | null;
  /** The author's restrictions, current and recent. */
  readonly restrictions: readonly RestrictionView[];
}

async function caseView(ctx: OperationContext, row: CaseRow): Promise<CaseView> {
  const [item] = await queueItems(ctx, [row]);
  const target = await resolveCaseTarget(ctx, row);
  const reports = await reportsOf(ctx, row.id);
  const decisions = await decisionsOf(ctx, row.id);
  const labels = await personLabels(ctx, reports.map(report => report.reporterPersonId));
  const deciders = await personLabels(ctx, decisions.map(item => item.decidedByPersonId).filter((id): id is Id => id !== null));
  const [handover] = await ctx.tx.select().from(intranetEthicsHandover)
    .where(and(eq(intranetEthicsHandover.organizationId, ctx.organization.id), eq(intranetEthicsHandover.caseId, row.id)));
  const appealed = row.state === 'appealed';
  const candidates: readonly Outcome[] = appealed ? APPEAL_OUTCOMES : FIRST_OUTCOMES;
  const decider = await linkedPersonOf(ctx);
  const parties = await partiesOf(ctx, row, target);
  const blocked = row.state === 'closed' ? 'case_closed' : decisionRefusal({ state: row.state, outcome: candidates[0]!, reason: 'x', decider, parties });
  const outcomes = blocked || (row.targetKind === 'attachment' && !target.attachment)
    ? []
    : candidates.filter(outcome => !(outcome === 'lock_comments' && target.ref.kind !== 'publication'));
  const privateReports = row.targetKind === 'attachment' && decider !== null
    && (decider === parties.authorPersonId || parties.reporterPersonIds.includes(decider) || blocked === 'appeal_decider_excluded');
  const file = target.attachment;
  const links: Readonly<Record<Id, ReadLink>> = file && !privateReports
    ? await readLinks(ctx, { documentVersionIds: [file.documentVersionId], rendition: file.kind === 'image' ? 'display' : 'original', inline: file.kind === 'image' })
    : {};
  return {
    ...item!,
    text: await targetText(ctx, target),
    attachmentLink: file ? links[file.documentVersionId] ?? null : null,
    reportsMade: (privateReports ? [] : reports).map(report => ({
      reporter: labels.get(report.reporterPersonId)!,
      reason: report.reason,
      note: report.note,
      shareWithEthics: report.shareWithEthics,
      reportedAt: report.reportedAt,
    })),
    decisions: decisions.map(decision => ({
      stage: decision.stage,
      outcome: decision.outcome,
      reason: decision.reason,
      decidedBy: decision.decidedByPersonId ? deciders.get(decision.decidedByPersonId)?.name ?? null : null,
      decidedAt: decision.decidedAt,
    })),
    outcomeReason: row.outcomeReason,
    appealText: row.appealText,
    handover: handover ? { at: handover.handedOverAt, reporterShared: handover.reporterShared } : null,
    ethics: privateReports ? null : await channelFor(ctx, reports.find(item => item.shareWithEthics)?.reporterPersonId ?? target.authorPersonId ?? decider),
    ethicsSuggested: reports.some(report => ETHICS_REASONS.includes(report.reason)),
    outcomes,
    blocked,
    restrictions: target.authorPersonId ? await currentRestrictions(ctx, { personIds: [target.authorPersonId] }) : [],
  };
}

export const moderationCase = defineQuery('intranet.moderationCase', async (ctx, input: { id: Id }): Promise<CaseView> => {
  if (!ctx.can(INTRANET_MODERATE)) throw noPermission(INTRANET_MODERATE);
  const row = await findCase(ctx, input.id);
  if (!await mayOpenCase(ctx, row)) throw notFound('moderation_case');
  return caseView(ctx, row);
});
