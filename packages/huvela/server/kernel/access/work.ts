/**
 * The access module's due work (ADR 0012), scheduled when a Grant with a maximum duration (a
 * Designated Reviewer's) is given, and cancelled when it is ended early:
 *
 * - `access.designatedReviewerExpiring`: `EXPIRY_WARNING_DAYS` before the Grant ends, the event
 *   `access.grant.expiryWarned.v1` is published, so that its renewal becomes an item for the privacy
 *   officer (the agenda and notification modules subscribe from their composition files). The
 *   handler re-reads the Grant and does nothing once it ended or expired.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { CommandContext } from '../http';
import { Id } from '../ids';
import { publish } from '../outbox';
import { defineWorkKind } from '../scheduler';
import { grantExpiryWarned } from './events';
import { accessGrantKind } from './kinds';
import { accessGrant } from './schema';

export const designatedReviewerExpiring = defineWorkKind('access.designatedReviewerExpiring', z.object({ grantId: Id.schema }));

/** Warns that a constrained Grant is about to end, unless it already ended. A rerun publishes again; subscribers are idempotent. */
export async function warnExpiry(ctx: CommandContext, payload: { grantId: Id }): Promise<void> {
  const [row] = await ctx.tx.select().from(accessGrant)
    .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, payload.grantId)));
  if (!row || row.endsAt === null) return;
  const now = ctx.clock.now();
  if ((row.endedAt !== null && row.endedAt <= now) || row.endsAt <= now) return;
  await publish(ctx, grantExpiryWarned, {
    subject: { kind: accessGrantKind, id: row.id },
    data: { grantId: row.id, hostUserId: row.hostUserId, endsAt: row.endsAt },
  });
}
