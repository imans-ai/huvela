/**
 * Composition registration of operation group `requisitions` of the `recruiting` area: its subject
 * kinds, the Request Type `recruiting.requisition`, its capabilities, and the `recruiting.payRange`
 * port answered by compensation's `rangeFor` for a proposed hire. Run at boot by
 * `server/composition/recruiting.ts`, in the group order.
 */
import { rangeFor } from '../../areas/compensation';
import { quotaStatus } from '../../areas/obligations';
import { registerRequisitions } from '../../areas/recruiting';
import { type PayRangeSnapshot, registerPayRange, registerQuotaStatus } from '../../areas/recruiting/ports';

/** Compensation's pay bases, as a requisition's pay periods. */
const PERIOD_OF_BASIS = { monthly: 'month', hourly: 'hour', annual: 'year' } as const;

export function register(): void {
  registerRequisitions();
  registerQuotaStatus(async (ctx, input) => {
    if (!ctx.can('huvela.obligations.view')) return null;
    const result = await quotaStatus(ctx, input);
    return result.status === 'computed' ? { quotas: result.quotas } : null;
  });
  registerPayRange({
    async rangeFor(ctx, question): Promise<PayRangeSnapshot | null> {
      const answer = await rangeFor(ctx, {
        subject: { proposedHire: { legalEntityId: question.legalEntityId, establishmentId: question.establishmentId, kind: question.relationshipKind, jobId: question.jobId } },
        date: question.on,
      });
      if (answer.status !== 'found') return null;
      return {
        reference: `${answer.structureCode} · ${answer.grade.code}`,
        version: answer.structureVersionId,
        min: answer.min,
        max: answer.max,
        currency: answer.currency,
        payPeriod: PERIOD_OF_BASIS[answer.basis],
      };
    },
  });
}
