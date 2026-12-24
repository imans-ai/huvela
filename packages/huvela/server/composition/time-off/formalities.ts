/**
 * Composition registration of operation group `formalities` of the `time-off` area: its subject
 * kind, the reactions that re-list an absence's Formalities, its Agenda Source, and the `br` pack's
 * implementation of the `time-off.formalities` port (the `generic` pack lists none). Run at boot by
 * `server/composition/time-off.ts`, in the group order.
 */
import { noticeFacts } from '../../areas/journeys';
import { registerJourneyAction } from '../../areas/journeys/ports';
import { registerTimeOffFormalities, settlement, vacationTerminationCheck } from '../../areas/time-off';
import { registerPortImplementation } from '../../kernel/country';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { brFormalities } from '../../packs/br/time-off';

const reasonOf: Partial<Record<NonNullable<Awaited<ReturnType<typeof noticeFacts>>>['modality'], Parameters<typeof settlement>[1]['reasonClass']>> = {
  dismissal: 'without_cause', dismissal_for_cause: 'for_cause', resignation: 'resignation',
  mutual_agreement: 'mutual_agreement', end_of_term: 'end_of_term', death: 'death',
};

/** Use the same Time Off reading for the Journey and the Payroll input snapshot. */
export async function vacationSettlementOfNotice(ctx: OperationContext, notice: NonNullable<Awaited<ReturnType<typeof noticeFacts>>>) {
  if (!notice.communicated) return null;
  const { relationshipId } = notice;
  try {
    const { cancelled, truncated } = await vacationTerminationCheck(ctx, { relationshipId, lastDay: notice.terminationDate });
    // Do not pin held days that Time Off still shows beyond the termination date.
    if (cancelled.length || truncated.length) return null;
    return await settlement(ctx, {
      relationshipId, legalEnd: notice.projectedEnd ?? notice.terminationDate, reasonClass: reasonOf[notice.modality] ?? 'other',
    });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_permission') && !HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'not_found')) throw error;
    return null;
  }
}

export function register(): void {
  registerTimeOffFormalities();
  registerPortImplementation(brFormalities);
  registerJourneyAction({
    key: 'time-off.settlement', owner: 'time-off', statutory: true, params: {},
    async start(_ctx, { relationshipId }) {
      return relationshipId;
    },
    async status(ctx, ref) {
      const parsed = Id.schema.safeParse(ref);
      if (!parsed.success) return 'blocked';
      const relationshipId = parsed.data;
      const notice = await noticeFacts(ctx, { relationshipId });
      if (!notice?.communicated) return 'open';
      return (await vacationSettlementOfNotice(ctx, notice))?.status === 'settled' ? 'done' : 'blocked';
    },
    async reverse() {
      return 'nothing_to_reverse';
    },
  });
}
