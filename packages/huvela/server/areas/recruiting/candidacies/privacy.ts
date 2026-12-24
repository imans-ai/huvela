/**
 * Processing Registry declarations of operation group `candidacies` of the `recruiting` area (ADR
 * 0072). Spread into the area's `privacy.ts`.
 *
 * - `recruiting.selection`: the selection record, one record instance per Candidacy: the Candidacy,
 *   its submissions, transitions, flags, notes and the Messages about it; class `recruitment`,
 *   basis the steps prior to a contract. A Candidacy's purpose ends 90 days after it closes (its
 *   operational window, due work of this group); it is then retained-restricted and disposed of
 *   when its period ends, without touching the Person's other Candidacies. No Country Pack ships a
 *   retention period for this activity yet.
 * - The export lists every Candidacy of the Person with its stages by name, reasons by code,
 *   transitions, the spans it was on hold or waiting for the candidate (with the hold's reason),
 *   notes (retracted ones marked), Messages and submitted scorecards. Evaluators and other
 *   candidates are not named.
 * - The erase handler deletes one Candidacy's rows when the disposal names its instance, else every
 *   Candidacy of the Person at the Legal Entity.
 * - The evaluation group's Interviews, scorecards and Decisions belong to the same record instance:
 *   their tables are declared here, and its export and erase parts run inside these handlers.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { admissionStatus, discardResponse } from '../../../kernel/questionnaire';
import { recruitingCloseReason } from '../configuration/schema';
import { EVALUATION_TABLES, eraseEvaluation, exportEvaluation } from '../evaluation/erase';
import { recruitingMessage } from '../messages/schema';
import { recruitingOpening, recruitingOpeningStage } from '../openings/schema';
import { SELECTION_ACTIVITY, candidacyKind } from './kinds';
import { recruitingCandidacy, recruitingCandidacyNote, recruitingCandidacyPause, recruitingCandidacySubmission, recruitingCandidacyTransition, recruitingCandidateRecord, recruitingRequirementFlag } from './schema';

async function exportSelection(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const candidacies = await ctx.tx.select({
    id: recruitingCandidacy.id,
    opening: recruitingOpening.number,
    title: recruitingOpening.title,
    legalEntityId: recruitingCandidacy.legalEntityId,
    origin: recruitingCandidacy.origin,
    source: recruitingCandidacy.source,
    state: recruitingCandidacy.state,
    outcome: recruitingCandidacy.outcome,
    closeReason: recruitingCloseReason.code,
    closeNote: recruitingCandidacy.closeNote,
    closedBy: recruitingCandidacy.closedBy,
    closedAt: recruitingCandidacy.closedAt,
    cannotInformReason: recruitingCandidacy.cannotInformReason,
    createdAt: recruitingCandidacy.createdAt,
  }).from(recruitingCandidacy)
    .innerJoin(recruitingOpening, and(eq(recruitingOpening.organizationId, recruitingCandidacy.organizationId), eq(recruitingOpening.id, recruitingCandidacy.openingId)))
    .leftJoin(recruitingCloseReason, and(eq(recruitingCloseReason.organizationId, recruitingCandidacy.organizationId), eq(recruitingCloseReason.id, recruitingCandidacy.closeReasonId)))
    .where(and(eq(recruitingCandidacy.organizationId, of), eq(recruitingCandidacy.personId, personId)))
    .orderBy(asc(recruitingCandidacy.createdAt));
  const ids = candidacies.map(row => row.id);
  if (ids.length === 0) return [];
  const transitions = await ctx.tx.select({
    candidacyId: recruitingCandidacyTransition.candidacyId,
    event: recruitingCandidacyTransition.event,
    at: recruitingCandidacyTransition.at,
    toKind: recruitingCandidacyTransition.toKind,
    toStage: recruitingOpeningStage.name,
    outcome: recruitingCandidacyTransition.outcome,
    reason: recruitingCandidacyTransition.reason,
    means: recruitingCandidacyTransition.means,
  }).from(recruitingCandidacyTransition)
    .leftJoin(recruitingOpeningStage, and(eq(recruitingOpeningStage.organizationId, recruitingCandidacyTransition.organizationId), eq(recruitingOpeningStage.id, recruitingCandidacyTransition.toStageId)))
    .where(and(eq(recruitingCandidacyTransition.organizationId, of), inArray(recruitingCandidacyTransition.candidacyId, ids)))
    .orderBy(asc(recruitingCandidacyTransition.at));
  const notes = await ctx.tx.select({
    candidacyId: recruitingCandidacyNote.candidacyId,
    at: recruitingCandidacyNote.createdAt,
    visibility: recruitingCandidacyNote.visibility,
    body: recruitingCandidacyNote.body,
    retractedAt: recruitingCandidacyNote.retractedAt,
  }).from(recruitingCandidacyNote).where(and(eq(recruitingCandidacyNote.organizationId, of), inArray(recruitingCandidacyNote.candidacyId, ids)));
  const messages = await ctx.tx.select({
    candidacyId: recruitingMessage.candidacyId,
    kind: recruitingMessage.kind,
    subject: recruitingMessage.subject,
    body: recruitingMessage.body,
    channel: recruitingMessage.channel,
    state: recruitingMessage.state,
    sentAt: recruitingMessage.sentAt,
  }).from(recruitingMessage).where(and(eq(recruitingMessage.organizationId, of), inArray(recruitingMessage.candidacyId, ids)));
  const submissions = await ctx.tx.select({
    candidacyId: recruitingCandidacySubmission.candidacyId,
    number: recruitingCandidacySubmission.number,
    at: recruitingCandidacySubmission.at,
    profile: recruitingCandidacySubmission.profile,
  }).from(recruitingCandidacySubmission).where(and(eq(recruitingCandidacySubmission.organizationId, of), inArray(recruitingCandidacySubmission.candidacyId, ids)));
  const flags = await ctx.tx.select({
    candidacyId: recruitingCandidacyPause.candidacyId,
    kind: recruitingCandidacyPause.kind,
    from: recruitingCandidacyPause.fromAt,
    to: recruitingCandidacyPause.toAt,
    reason: recruitingCandidacyPause.reason,
    reviewOn: recruitingCandidacyPause.reviewOn,
  }).from(recruitingCandidacyPause).where(and(eq(recruitingCandidacyPause.organizationId, of), inArray(recruitingCandidacyPause.candidacyId, ids)))
    .orderBy(asc(recruitingCandidacyPause.fromAt));
  const about = <T extends { candidacyId: Id }>(items: readonly T[], id: Id) => items.filter(item => item.candidacyId === id);
  const evaluation = await exportEvaluation(ctx, ids);
  const records = await ctx.tx.select({ candidacyId: recruitingCandidateRecord.candidacyId, at: recruitingCandidateRecord.at, kind: recruitingCandidateRecord.kind, details: recruitingCandidateRecord.details, protectedDetails: recruitingCandidateRecord.protectedDetails })
    .from(recruitingCandidateRecord).where(and(eq(recruitingCandidateRecord.organizationId, of), inArray(recruitingCandidateRecord.candidacyId, ids)));
  const requirements = await ctx.tx.select({ candidacyId: recruitingRequirementFlag.candidacyId, rule: recruitingRequirementFlag.rule, answer: recruitingRequirementFlag.answer, state: recruitingRequirementFlag.state })
    .from(recruitingRequirementFlag).where(and(eq(recruitingRequirementFlag.organizationId, of), inArray(recruitingRequirementFlag.candidacyId, ids)));
  return candidacies.map(candidacy => ({
    ...candidacy,
    submissions: about(submissions, candidacy.id),
    transitions: about(transitions, candidacy.id),
    flags: about(flags, candidacy.id),
    requirementFlags: about(requirements, candidacy.id),
    notes: about(notes, candidacy.id).map(item => ({ ...item, retracted: item.retractedAt !== null })),
    messages: about(messages, candidacy.id),
    evaluation: evaluation.get(candidacy.id) ?? null,
    selectionRecord: about(records, candidacy.id),
  }));
}

async function eraseSelection(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const instance = scope.instance?.kind === candidacyKind ? scope.instance.id : null;
  const rows = await ctx.tx.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy).where(and(
    eq(recruitingCandidacy.organizationId, of),
    eq(recruitingCandidacy.personId, personId),
    eq(recruitingCandidacy.legalEntityId, scope.legalEntityId),
    instance ? eq(recruitingCandidacy.id, instance) : undefined,
  ));
  if (rows.length === 0) return;
  // A Candidacy a merge folded into one of these goes with it.
  const folded = await ctx.tx.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, of), inArray(recruitingCandidacy.foldedIntoId, rows.map(row => row.id))));
  const ids = [...rows, ...folded].map(row => row.id);
  await eraseEvaluation(ctx, ids);
  const submissions = await ctx.tx.select({ admissionId: recruitingCandidacySubmission.admissionId }).from(recruitingCandidacySubmission)
    .where(and(eq(recruitingCandidacySubmission.organizationId, of), inArray(recruitingCandidacySubmission.candidacyId, ids)));
  for (const { admissionId } of submissions) {
    if (!admissionId) continue;
    const admission = await admissionStatus(ctx, { admissionId });
    if (admission.personId && admission.state !== 'withdrawn') {
      await discardResponse(ctx, { collectionId: admission.collectionId, personId: admission.personId, reason: 'Privacy disposal' });
    }
  }
  await ctx.tx.delete(recruitingCandidacyPause).where(and(eq(recruitingCandidacyPause.organizationId, of), inArray(recruitingCandidacyPause.candidacyId, ids)));
  await ctx.tx.delete(recruitingCandidacyNote).where(and(eq(recruitingCandidacyNote.organizationId, of), inArray(recruitingCandidacyNote.candidacyId, ids)));
  await ctx.tx.delete(recruitingMessage).where(and(eq(recruitingMessage.organizationId, of), inArray(recruitingMessage.candidacyId, ids)));
  await ctx.tx.delete(recruitingCandidacyTransition).where(and(eq(recruitingCandidacyTransition.organizationId, of), inArray(recruitingCandidacyTransition.candidacyId, ids)));
  await ctx.tx.delete(recruitingCandidacySubmission).where(and(eq(recruitingCandidacySubmission.organizationId, of), inArray(recruitingCandidacySubmission.candidacyId, ids)));
  await ctx.tx.delete(recruitingCandidacy).where(and(eq(recruitingCandidacy.organizationId, of), inArray(recruitingCandidacy.id, ids)));
}

export const privacy = [
  {
    activity: SELECTION_ACTIVITY,
    purposeKey: 'huvela.recruiting.candidacies.privacy.selection',
    dataClasses: ['recruitment', 'protected'],
    tables: [recruitingCandidacy, recruitingCandidacySubmission, recruitingCandidacyTransition, recruitingCandidacyNote, recruitingCandidacyPause, recruitingRequirementFlag, recruitingCandidateRecord, recruitingMessage, ...EVALUATION_TABLES],
    legalBasis: 'contract',
    retention: SELECTION_ACTIVITY,
    async export(ctx: OperationContext, personId: Id) {
      return exportSelection(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseSelection(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
