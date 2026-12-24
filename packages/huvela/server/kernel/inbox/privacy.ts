/**
 * The personal data the `inbox` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * The Inbox is a read model over its owners' records, which declare their own data. It holds only
 * its Inbox Acknowledgements: who was asked to see what an area names, and when they said they saw
 * it, as which Host User. The purpose is telling people of their work (ADR 0007); the basis is the
 * contract. An acknowledgement is not evidence of anything, so it is kept as long as the records of
 * the relationship it belongs to (`labour.records`) and erased with them. Not legal advice.
 */
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { inboxAcknowledgement } from './schema';

/** A Person's Inbox Acknowledgements, for an access request. */
async function exportAcknowledgements(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    key: inboxAcknowledgement.key,
    title: inboxAcknowledgement.title,
    titleKey: inboxAcknowledgement.titleKey,
    requestedAt: inboxAcknowledgement.requestedAt,
    seenAt: inboxAcknowledgement.seenAt,
  }).from(inboxAcknowledgement)
    .where(and(eq(inboxAcknowledgement.organizationId, ctx.organization.id), eq(inboxAcknowledgement.recipientPersonId, personId)))
    .orderBy(asc(inboxAcknowledgement.requestedAt));
}

/** Deletes a Person's Inbox Acknowledgements of the Legal Entity disposed of, and those of none. */
async function eraseAcknowledgements(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(inboxAcknowledgement).where(and(
    eq(inboxAcknowledgement.organizationId, ctx.organization.id),
    eq(inboxAcknowledgement.recipientPersonId, personId),
    or(eq(inboxAcknowledgement.legalEntityId, scope.legalEntityId), isNull(inboxAcknowledgement.legalEntityId)),
  ));
}

export const privacy = [
  {
    activity: 'inbox.acknowledgements',
    purposeKey: 'huvela.inbox.privacy.acknowledgements',
    dataClasses: ['directory'],
    tables: [inboxAcknowledgement],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportAcknowledgements,
    erase: eraseAcknowledgements,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
