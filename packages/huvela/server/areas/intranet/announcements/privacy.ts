/**
 * Processing Registry declarations of operation group `announcements` of the `intranet` area.
 * Spread into the area's `privacy.ts`. Bases are defaults pending validation.
 *
 * - `intranet.reading_confirmation`: Read Confirmation Requests, confirmations, first opens and
 *   Attestations; class `intranet_activity`, held by no Access Profile; basis legitimate interest
 *   (the exercise of rights in proceedings for confirmations). Retention: requests,
 *   confirmations and Attestations two years after the announcement expires and never more than
 *   two years after the person's last relationship ends; a first open 90 days after expiry, by the
 *   area's own due work (`intranet.openPurge`) until `privacy` has item-scoped rules.
 * - `intranet.follow_up`: the per-person state "opened, not confirmed" shown to the publishing team
 *   and the current line manager, with the Acceptance state read live from `documents`; basis
 *   legitimate interest with a written balancing test, flagged for an impact report, never legal
 *   obligation, never used for performance, pay or discipline. It stores nothing of its own: the
 *   open fact is shown only while the request is pending and the announcement has not expired.
 *
 * The export returns the person's own requests, confirmations, opens and the Attestations about
 * them; the erase handler removes them, inside the disposal path.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { READING_RETENTION } from './kinds';
import {
  intranetAnnouncementOpen, intranetAttestation, intranetReadConfirmation, intranetReadConfirmationRequest,
} from './schema';

async function exportReading(ctx: OperationContext, personId: Id) {
  const organizationId = ctx.organization.id;
  const requests = await ctx.tx.select({
    id: intranetReadConfirmationRequest.id,
    publicationId: intranetReadConfirmationRequest.publicationId,
    state: intranetReadConfirmationRequest.state,
    dueOn: intranetReadConfirmationRequest.dueOn,
    reason: intranetReadConfirmationRequest.reason,
  }).from(intranetReadConfirmationRequest)
    .where(and(eq(intranetReadConfirmationRequest.organizationId, organizationId), eq(intranetReadConfirmationRequest.personId, personId)));
  const confirmations = requests.length > 0
    ? await ctx.tx.select({ requestId: intranetReadConfirmation.requestId, confirmedAt: intranetReadConfirmation.confirmedAt, method: intranetReadConfirmation.method, locale: intranetReadConfirmation.locale })
        .from(intranetReadConfirmation)
        .where(and(eq(intranetReadConfirmation.organizationId, organizationId), inArray(intranetReadConfirmation.requestId, requests.map(item => item.id))))
    : [];
  const opens = await ctx.tx.select({ publicationId: intranetAnnouncementOpen.publicationId, firstOpenedOn: intranetAnnouncementOpen.firstOpenedOn }).from(intranetAnnouncementOpen)
    .where(and(eq(intranetAnnouncementOpen.organizationId, organizationId), eq(intranetAnnouncementOpen.personId, personId)));
  const attestations = await ctx.tx.select({ publicationId: intranetAttestation.publicationId, state: intranetAttestation.state, disputeText: intranetAttestation.disputeText })
    .from(intranetAttestation)
    .where(and(eq(intranetAttestation.organizationId, organizationId), eq(intranetAttestation.personId, personId)));
  return { requests, confirmations, opens, attestations };
}

async function eraseReading(ctx: OperationContext, personId: Id, scope: ErasureScope) {
  const organizationId = ctx.organization.id;
  const requests = await ctx.tx.select({ id: intranetReadConfirmationRequest.id }).from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, organizationId),
    eq(intranetReadConfirmationRequest.personId, personId),
    eq(intranetReadConfirmationRequest.legalEntityId, scope.legalEntityId),
  ));
  const ids = requests.map(item => item.id);
  if (ids.length > 0) {
    await ctx.tx.delete(intranetReadConfirmation).where(and(eq(intranetReadConfirmation.organizationId, organizationId), inArray(intranetReadConfirmation.requestId, ids)));
    await ctx.tx.delete(intranetReadConfirmationRequest).where(and(eq(intranetReadConfirmationRequest.organizationId, organizationId), inArray(intranetReadConfirmationRequest.id, ids)));
  }
  await ctx.tx.delete(intranetAnnouncementOpen).where(and(eq(intranetAnnouncementOpen.organizationId, organizationId), eq(intranetAnnouncementOpen.personId, personId)));
  await ctx.tx.delete(intranetAttestation).where(and(eq(intranetAttestation.organizationId, organizationId), eq(intranetAttestation.personId, personId)));
}

export const privacy = [
  {
    activity: 'intranet.reading_confirmation',
    purposeKey: 'huvela.intranet.announcements.privacy.reading_confirmation',
    dataClasses: ['intranet_activity'],
    tables: [intranetReadConfirmationRequest, intranetReadConfirmation, intranetAnnouncementOpen, intranetAttestation],
    legalBasis: 'legitimate_interest',
    retention: READING_RETENTION,
    async export(ctx: OperationContext, personId: Id) {
      return exportReading(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseReading(ctx, personId, scope);
    },
  },
  {
    activity: 'intranet.follow_up',
    purposeKey: 'huvela.intranet.announcements.privacy.follow_up',
    dataClasses: ['intranet_activity'],
    tables: [],
    legalBasis: 'legitimate_interest',
    retention: 'intranet.follow_up',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
