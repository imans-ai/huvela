/**
 * Returns and responses, recorded by hand with their evidence Document.
 *
 * - `recordResponse`: what the counterparty or the authority answered about an Obligation: for a
 *   filing, about its latest revision (a receipt accepts it, or excludes it for an exclusion; the
 *   processor's word without a receipt is only `acknowledged`; a protocol is `processing`; a
 *   rejection returns it with the authority's messages); for a duty, about its last attempt (a
 *   return reopens it). A rejection or return notifies the responsible.
 * - `decideRejection`: the disposition of a rejection (`correct_source`: the fact is fixed through
 *   its owning area and a new revision follows; `processor_corrected`: the processor's receipt is
 *   recorded next; `no_change`), and whether a difference with Huvela's facts stays open.
 * - `recordExternalFiling`: an event filed outside Huvela with its receipt, so that a requirement
 *   waiting on that predecessor can go on.
 */
import { and, desc, eq } from 'drizzle-orm';
import { facts as relationshipFacts } from '../../people';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, type CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { type RejectionDisposition, authorityAfter } from '../filings/domain/filing';
import { filingsPortOf, recheckBlocked } from '../filings/requirements';
import { obligationsFilingRequirement, obligationsFilingRevision } from '../filings/schema';
import { authorizeObligationWrite } from '../register/access';
import { isLive } from '../register/domain/obligation';
import { notFound, refuse } from '../register/errors';
import { OBLIGATIONS_MANAGE, actorId, externalFilingKind, filingRequirementKind, obligationsToday, requirePermission } from '../register/kinds';
import { auditSubject } from '../register/opening';
import { obligationsAttempt, obligationsObligation } from '../register/schema';
import { type ResponseOutcome, obligationStateAfter } from './domain/responses';
import { filingResponded } from './events';
import { type AuthorityMessage, obligationsExternalFiling, obligationsRejectionDecision, obligationsResponse } from './schema';

export interface RecordResponseInput {
  readonly obligationId: Id;
  readonly outcome: ResponseOutcome;
  readonly receipt?: string | null;
  readonly messages?: readonly AuthorityMessage[] | null;
  readonly respondedOn: LocalDate;
  readonly documentId?: Id | null;
  readonly onBehalfOf?: string | null;
}

export const recordResponse = defineCommand('obligations.recordResponse', async (ctx, input: RecordResponseInput) => {
  const row = await authorizeObligationWrite(ctx, input.obligationId, OBLIGATIONS_MANAGE);
  ctx.expectVersion(row.version);
  if (!isLive(row.state) && !(row.state === 'fulfilled' && input.outcome === 'rejected')) throw refuse('domain_rule_violated', 'obligation_closed');
  const respondedOn = LocalDate.parse(input.respondedOn);
  if (LocalDate.compare(respondedOn, obligationsToday(ctx)) > 0) throw refuse('invalid_input', 'delivered_in_future', ['respondedOn']);
  const receipt = input.receipt?.trim() || null;
  const messages = (input.messages ?? []).map(item => ({ code: item.code?.trim() || null, text: item.text.trim() }));
  if (input.outcome === 'rejected' && messages.length === 0) throw refuse('invalid_input', 'messages_required', ['messages']);
  if (input.documentId) await getDocument(ctx, { id: input.documentId });

  let revisionId: Id | null = null;
  let attemptId: Id | null = null;
  if (row.kind === 'filing') {
    const [requirement] = await ctx.tx.select().from(obligationsFilingRequirement)
      .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.obligationId, row.id)))
      .for('update');
    if (!requirement) throw notFound('filing_requirement');
    if (requirement.dispatch !== 'dispatched') throw refuse('domain_rule_violated', 'not_dispatched');
    const [revision] = await ctx.tx.select().from(obligationsFilingRevision)
      .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, requirement.id)))
      .orderBy(desc(obligationsFilingRevision.number))
      .limit(1);
    if (!revision) throw notFound('filing_revision');
    revisionId = revision.id;
    const authority = authorityAfter({ outcome: input.outcome, receipt, action: revision.action });
    await ctx.tx.update(obligationsFilingRequirement)
      .set({
        authority,
        ...(authority === 'accepted' || authority === 'excluded' ? { receipt } : {}),
        ...(authority === 'rejected' ? { dispatch: 'pending' as const, preparation: 'ready' as const } : {}),
        version: requirement.version + 1,
        updatedAt: ctx.clock.now(),
      })
      .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirement.id)));
    await publish(ctx, filingResponded, {
      subject: { kind: filingRequirementKind, id: requirement.id },
      data: { requirementId: requirement.id, obligationId: row.id, legalEntityId: row.legalEntityId, eventType: requirement.eventType, authority },
    });
  }
  else {
    const [attempt] = await ctx.tx.select({ id: obligationsAttempt.id }).from(obligationsAttempt)
      .where(and(eq(obligationsAttempt.organizationId, ctx.organization.id), eq(obligationsAttempt.obligationId, row.id)))
      .orderBy(desc(obligationsAttempt.recordedAt))
      .limit(1);
    if (!attempt) throw refuse('domain_rule_violated', 'no_attempt');
    attemptId = attempt.id;
  }

  const [response] = await ctx.tx.insert(obligationsResponse).values({
    organizationId: ctx.organization.id,
    obligationId: row.id,
    attemptId,
    revisionId,
    outcome: input.outcome,
    receipt,
    messages,
    respondedOn,
    documentId: input.documentId ?? null,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    recordedAt: ctx.clock.now(),
  }).returning();
  // A receipt fulfils a filing; for a duty it fulfils only what asks for a receipt or less.
  const state = obligationStateAfter({ current: row.state, outcome: input.outcome, receipt: row.kind === 'filing' || row.completion === 'receipt' ? receipt : null });
  const [updated] = await ctx.tx.update(obligationsObligation)
    .set({
      state: state === 'delivered' && row.state === 'fulfilled' ? row.state : state,
      ...(state === 'fulfilled' ? { closedAt: ctx.clock.now() } : {}),
      ...(state === 'returned' ? { closedAt: null } : {}),
      version: row.version + 1,
      updatedAt: ctx.clock.now(),
    })
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: `obligations.response.${input.outcome}`,
    subject: auditSubject(row),
    changes: [
      { table: obligationsResponse, id: response!.id, fields: [obligationsResponse.outcome, obligationsResponse.receipt, obligationsResponse.documentId] },
      { table: obligationsObligation, id: row.id, fields: [obligationsObligation.state] },
    ],
  });
  if (updated!.state === 'fulfilled' && row.kind === 'filing') await recheckBlocked(ctx, row.legalEntityId, row.relationshipId);
  return { id: response!.id, obligationId: row.id, state: updated!.state, version: updated!.version };
});

/** The disposition of a rejection, with its reason. */
export const decideRejection = defineCommand('obligations.decideRejection', async (ctx, input: { responseId: Id; disposition: RejectionDisposition; divergenceOpen?: boolean | null; reason: string }) => {
  const [response] = await ctx.tx.select().from(obligationsResponse)
    .where(and(eq(obligationsResponse.organizationId, ctx.organization.id), eq(obligationsResponse.id, input.responseId)))
    .limit(1);
  if (!response) throw notFound('response');
  const row = await authorizeObligationWrite(ctx, response.obligationId, OBLIGATIONS_MANAGE);
  if (response.outcome !== 'rejected') throw refuse('domain_rule_violated', 'not_a_rejection');
  const [existing] = await ctx.tx.select({ id: obligationsRejectionDecision.id }).from(obligationsRejectionDecision)
    .where(and(eq(obligationsRejectionDecision.organizationId, ctx.organization.id), eq(obligationsRejectionDecision.responseId, response.id)))
    .limit(1);
  if (existing) throw refuse('domain_rule_violated', 'already_decided');
  const reason = input.reason.trim();
  if (reason.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const classification = filingsPortOf(entity.country, response.respondedOn)?.classifyRejection(response.messages) ?? 'other';
  const [decision] = await ctx.tx.insert(obligationsRejectionDecision).values({
    organizationId: ctx.organization.id,
    responseId: response.id,
    disposition: input.disposition,
    divergenceOpen: input.disposition === 'processor_corrected' && (input.divergenceOpen ?? false),
    reason,
    decidedBy: actorId(ctx),
    decidedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'obligations.rejection.decided',
    subject: auditSubject(row),
    reason,
    changes: [{ table: obligationsRejectionDecision, id: decision!.id, fields: [obligationsRejectionDecision.disposition, obligationsRejectionDecision.divergenceOpen] }],
  });
  return { id: decision!.id, disposition: decision!.disposition, classification };
});

export interface ExternalFilingInput {
  readonly legalEntityId: Id;
  readonly eventType: string;
  readonly relationshipId?: Id | null;
  readonly factDate?: LocalDate | null;
  readonly receipt: string;
  readonly environment?: 'production' | 'restricted' | null;
  readonly documentId?: Id | null;
  readonly requirementId?: Id | null;
}

/**
 * Records an event filed outside Huvela (by hand; the Opening State import is later), then
 * re-checks the requirements blocked on unknown history at the Legal Entity or relationship.
 */
export const recordExternalFiling = defineCommand('obligations.recordExternalFiling', async (ctx, input: ExternalFilingInput) => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const receipt = input.receipt.trim();
  if (!receipt) throw refuse('invalid_input', 'needs_receipt', ['receipt']);
  const eventType = input.eventType.trim().toUpperCase();
  const [requirement] = input.requirementId
    ? await ctx.tx.select().from(obligationsFilingRequirement)
        .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, input.requirementId)))
    : [];
  if (input.requirementId && !requirement) throw notFound('filing_requirement');
  const obligation = requirement ? await authorizeObligationWrite(ctx, requirement.obligationId, OBLIGATIONS_MANAGE) : null;
  if (requirement && (requirement.eventType !== eventType || obligation?.legalEntityId !== entity.id || obligation.relationshipId !== (input.relationshipId ?? null) || requirement.mark)) throw refuse('invalid_input', 'external_filing_subject', ['requirementId']);
  let personId: Id | null = null;
  if (input.relationshipId) {
    const view = await relationshipFacts(ctx, { relationshipId: input.relationshipId, date: input.factDate ? LocalDate.parse(input.factDate) : obligationsToday(ctx), groups: [] });
    if (view.legalEntityId !== entity.id) throw refuse('invalid_input', 'relationship_other_entity', ['relationshipId']);
    personId = view.personId;
    await authorize(ctx, { capability: OBLIGATIONS_MANAGE, subject: { personId, relationshipId: input.relationshipId, legalEntityId: entity.id }, classes: ['employment'] });
  }
  else {
    requirePermission(ctx, OBLIGATIONS_MANAGE);
  }
  if (input.documentId) await getDocument(ctx, { id: input.documentId });
  const [created] = await ctx.tx.insert(obligationsExternalFiling).values({
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    eventType,
    personId,
    relationshipId: input.relationshipId ?? null,
    factDate: input.factDate ? LocalDate.parse(input.factDate) : null,
    receipt,
    environment: input.environment ?? 'production',
    documentId: input.documentId ?? null,
    source: 'hand',
    recordedBy: actorId(ctx),
    recordedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'obligations.external_filing.recorded',
    subject: { kind: externalFilingKind, id: created!.id, legalEntityId: entity.id, ...(personId ? { personId } : {}), ...(input.relationshipId ? { employmentRelationshipId: input.relationshipId } : {}) },
    changes: [{ table: obligationsExternalFiling, id: created!.id, fields: [obligationsExternalFiling.eventType, obligationsExternalFiling.receipt] }],
  });
  if (requirement && obligation && input.environment !== 'restricted') {
    await ctx.tx.update(obligationsFilingRequirement).set({ mark: 'filed_externally', authority: 'accepted', receipt, version: requirement.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirement.id)));
    await ctx.tx.update(obligationsObligation).set({ state: 'fulfilled', closedAt: ctx.clock.now(), version: obligation.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, obligation.id)));
    await recordAuditEvent(ctx, { action: 'obligations.filing_requirement.filed_externally', subject: auditSubject(obligation), changes: [
      { table: obligationsFilingRequirement, id: requirement.id, fields: [obligationsFilingRequirement.mark, obligationsFilingRequirement.authority] },
      { table: obligationsObligation, id: obligation.id, fields: [obligationsObligation.state] },
    ] });
  }
  await recheckBlocked(ctx, entity.id, input.relationshipId ?? null);
  return { id: created!.id };
});

/** Records an external receipt from a registered producer's separately authorized source fact. */
export async function recordProducerReceipt(ctx: CommandContext, input: { producer: string; subjectId: Id; legalEntityId: Id; personId: Id; relationshipId: Id; eventType: string; factDate: LocalDate; receipt: string }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) throw new HuvelaError('no_access');
  const t = obligationsObligation;
  const [obligation] = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), eq(t.producer, input.producer), eq(t.subjectId, input.subjectId), eq(t.eventType, input.eventType))).for('update');
  if (!obligation || obligation.state === 'fulfilled') return;
  if (obligation.legalEntityId !== input.legalEntityId || obligation.personId !== input.personId || obligation.relationshipId !== input.relationshipId) throw refuse('invalid_input', 'external_filing_subject');
  const r = obligationsFilingRequirement;
  const [requirement] = await ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.obligationId, obligation.id))).for('update');
  if (!requirement || requirement.mark !== null) return;
  const x = obligationsExternalFiling;
  const [record] = await ctx.tx.insert(x).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, eventType: input.eventType, personId: input.personId,
    relationshipId: input.relationshipId, factDate: input.factDate, receipt: input.receipt, environment: 'production', source: 'hand', recordedBy: actorId(ctx), recordedAt: ctx.clock.now(),
  }).returning({ id: x.id });
  await ctx.tx.update(r).set({ mark: 'filed_externally', authority: 'accepted', receipt: input.receipt, version: requirement.version + 1, updatedAt: ctx.clock.now() }).where(eq(r.id, requirement.id));
  await ctx.tx.update(t).set({ state: 'fulfilled', closedAt: ctx.clock.now(), version: obligation.version + 1, updatedAt: ctx.clock.now() }).where(eq(t.id, obligation.id));
  await recordAuditEvent(ctx, { action: 'obligations.filing_requirement.filed_externally', subject: auditSubject(obligation), changes: [
    { table: x, id: record!.id, fields: [x.eventType, x.receipt] }, { table: r, id: requirement.id, fields: [r.mark, r.authority] }, { table: t, id: obligation.id, fields: [t.state] },
  ] });
}
