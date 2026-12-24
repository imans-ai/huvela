/**
 * Whether an overtime kind of a day goes to pay or to the hour bank (decided by the plan when the
 * day is classified, never per occurrence), given to the `results` group through
 * `registerOvertimeDestination`. Without an enrolment, or for regular time, it is pay.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { OvertimeDestination, PartitionKind } from '../results/ports';
import type { PlanVersionRow } from './plans';
import { FEED_KINDS, type FeedKind } from './schema';
import { enrolledPlan, relationshipSubject } from './shared';

async function destinations(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }) {
  const out = new Map<Id, (date: LocalDate, kind: PartitionKind) => 'pay' | 'bank'>();
  for (const relationshipId of input.relationshipIds) {
    const byDate = new Map<LocalDate, PlanVersionRow | null>();
    const subject = await relationshipSubject(ctx, relationshipId).catch(() => null);
    if (!subject) continue;
    for (let day = input.from; day <= input.to; day = LocalDate.addDays(day, 1)) {
      byDate.set(day, await enrolledPlan(ctx, { relationshipId, date: day }, subject.legalEntityId));
    }
    out.set(relationshipId, (date, kind) => {
      const plan = byDate.get(date) ?? null;
      if (!plan || !(FEED_KINDS as readonly string[]).includes(kind)) return 'pay';
      return plan.feeds[kind as FeedKind];
    });
  }
  return out;
}

export const bankDestinations: OvertimeDestination = { id: 'worktime.bank', destinations };
