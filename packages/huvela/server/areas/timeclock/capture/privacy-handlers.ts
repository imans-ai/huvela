/** Access-request export and disposal of Capture Evidence (ADR 0045): the person's own rows; disposal deletes them whole. */
import { and, eq } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeclockCaptureEvidence } from './schema';

export async function exportEvidence(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select({
    journalId: timeclockCaptureEvidence.journalId,
    latitude: timeclockCaptureEvidence.latitude,
    longitude: timeclockCaptureEvidence.longitude,
    accuracyMeters: timeclockCaptureEvidence.accuracyMeters,
    ipAddress: timeclockCaptureEvidence.ipAddress,
    disposeOn: timeclockCaptureEvidence.disposeOn,
  }).from(timeclockCaptureEvidence)
    .where(and(eq(timeclockCaptureEvidence.organizationId, ctx.organization.id), eq(timeclockCaptureEvidence.personId, personId)));
  return { captureEvidence: rows };
}

export async function eraseEvidence(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(timeclockCaptureEvidence).where(and(
    eq(timeclockCaptureEvidence.organizationId, ctx.organization.id),
    eq(timeclockCaptureEvidence.personId, personId),
    eq(timeclockCaptureEvidence.legalEntityId, scope.legalEntityId),
  ));
}
