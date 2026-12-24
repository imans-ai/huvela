/**
 * The review of uploads: a person's upload waits as a draft (`pending_review`) until HR accepts it
 * (the `documents` kernel issues the version: immutable Evidence, the request fulfilled, the
 * person's Task ready to complete) or rejects it with a reason (the request opens again).
 *
 * - `reviewQueue(ctx, {})`: the uploads waiting for review about relationships the viewer reaches
 *   under `huvela.people.view`, for types whose Data Class the viewer's rule allows; oldest first.
 * - `reviewDocument(ctx, { documentId, versionId, decision, reason? })` (send the Document's
 *   version): accepts or rejects; an accepted Document of a type whose expiry or renewal is tracked
 *   schedules its renewal request. An accepted Document may be the evidence of a Personal Data
 *   Change Request of the field group its policy names.
 */
import { and, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type DocumentView, documentFacts, documentKind, getDocument, issueVersion, rejectVersion } from '../../../../kernel/documents';
import { type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { displayNames } from '../../identity/persons/names';
import { relationshipPopulation } from '../../relationships/core/access';
import { peopleRelationship } from '../../relationships/core/schema';
import { reachedRelationships } from './access';
import { typeLabelKey } from './evaluation';
import { refuse } from './errors';
import { VIEW, requirementsToday } from './kinds';
import { policiesFor } from './policies';
import { watchRenewals } from './raise';

export const REVIEW_DECISIONS = ['accept', 'reject'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

/** An upload waiting for review, without its content (opened through a read link). */
export interface ReviewItem {
  readonly documentId: Id;
  readonly versionId: Id;
  readonly documentVersion: number;
  readonly type: string;
  readonly labelKey: string;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id | null;
  readonly fileName: string;
  readonly submittedAt: string;
}

export interface ReviewQueue {
  readonly items: readonly ReviewItem[];
}

/** The uploads waiting for review that the viewer may decide, oldest first. */
export const reviewQueue = defineQuery('people.documentReviewQueue', async (ctx, _input: Record<string, never>): Promise<ReviewQueue> => {
  const reached = await relationshipPopulation(ctx, VIEW);
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId })
    .from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), sql`${reached}`));
  if (rows.length === 0) return { items: [] };
  const pending = (await documentFacts(ctx, { personIds: rows.map(row => row.personId) })).filter(view => view.draft !== null && view.personId !== null);
  if (pending.length === 0) return { items: [] };
  const relationships = await reachedRelationships(ctx, {
    capability: VIEW,
    relationshipIds: rows.map(row => row.id),
    classes: [...new Set(pending.map(view => view.dataClass))],
  });
  const classesOf = (view: DocumentView) => relationships
    .filter(item => (view.relationshipId ? item.id === view.relationshipId : item.personId === view.personId))
    .flatMap(item => [...item.classes]);
  const visible = pending.filter(view => classesOf(view).includes(view.dataClass));
  const names = await displayNames(ctx, { personIds: visible.map(view => view.personId!), purpose: 'everyday' });
  const policies = new Map<string, Awaited<ReturnType<typeof policiesFor>>>();
  const items: ReviewItem[] = [];
  for (const view of visible) {
    const legalEntityId = view.legalEntityId;
    if (!policies.has(legalEntityId)) policies.set(legalEntityId, await policiesForEntity(ctx, legalEntityId));
    items.push({
      documentId: view.id,
      versionId: view.draft!.id,
      documentVersion: view.version,
      type: view.type,
      labelKey: typeLabelKey(view.type, policies.get(legalEntityId)!.get(view.type)),
      personId: view.personId!,
      personName: names.get(view.personId!) ?? null,
      relationshipId: view.relationshipId,
      fileName: view.draft!.fileName,
      submittedAt: view.draft!.createdAt,
    });
  }
  return { items: items.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)) };
});

async function policiesForEntity(ctx: OperationContext, legalEntityId: Id): Promise<Awaited<ReturnType<typeof policiesFor>>> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return policiesFor(ctx, entity.country, requirementsToday(ctx));
}

export interface ReviewDocumentInput {
  readonly documentId: Id;
  readonly versionId: Id;
  readonly decision: ReviewDecision;
  /** Required to reject: the person sees it. */
  readonly reason?: string | null;
}

/**
 * Accepts or rejects an upload waiting for review (send the Document's version). Needs
 * `huvela.documents.manage` for the Document's class, as the `documents` kernel checks.
 */
export const reviewDocument = defineCommand('people.reviewDocument', async (ctx, input: ReviewDocumentInput): Promise<DocumentView> => {
  if (!(REVIEW_DECISIONS as readonly string[]).includes(input.decision)) throw refuse('invalid_input', 'review_decision', ['decision']);
  const reason = input.reason?.trim() || null;
  if (input.decision === 'reject' && reason === null) throw refuse('invalid_input', 'review_reason_required', ['reason']);
  const current = await getDocument(ctx, { id: input.documentId });
  ctx.expectVersion(current.version);
  if (current.draft?.id !== input.versionId) throw refuse('domain_rule_violated', 'review_not_pending', ['versionId']);
  const reviewed = input.decision === 'accept'
    ? await issueVersion(ctx, { documentId: input.documentId, versionId: input.versionId })
    : await rejectVersion(ctx, { documentId: input.documentId, versionId: input.versionId, reason: reason! });
  await recordAuditEvent(ctx, {
    action: input.decision === 'accept' ? 'people.document.accepted' : 'people.document.rejected',
    subject: {
      kind: documentKind,
      id: current.id,
      legalEntityId: current.legalEntityId,
      ...(current.personId ? { personId: current.personId } : {}),
      ...(current.relationshipId ? { employmentRelationshipId: current.relationshipId } : {}),
    },
    ...(reason ? { reason } : {}),
  });
  if (input.decision === 'accept') {
    const relationshipIds = current.relationshipId
      ? [current.relationshipId]
      : current.personId
        ? (await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
            .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, current.personId), eq(peopleRelationship.recordState, 'confirmed')))).map(row => row.id)
        : [];
    for (const relationshipId of relationshipIds) await watchRenewals(ctx, relationshipId);
  }
  return reviewed;
});
