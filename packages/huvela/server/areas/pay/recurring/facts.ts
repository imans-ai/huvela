/**
 * The pay facts compensation reads ("Ports": `payFacts`): base pay segments over a window and the
 * fixed-pay components in force on its last day, the Recurring Pay Elements whose Pay Element
 * counts as fixed pay, each valued with the closed Calculation Kinds and with its share of base
 * pay.
 *
 * The shape compensation's port expects differs from this one, and its adapter is written in
 * compensation's composition, not here. What the adapter maps, so that neither side guesses:
 * - `BasePaySegment.payUnit` becomes the port's `basis`: `monthly`, `hourly` and `annual` are
 *   its bases; `daily`, `weekly`, `fortnightly` and `per_unit` have none (unsupported there), and
 *   `variable_only` is `arrangement: commission_only` with no amount.
 * - `movementId` is what the adapter reads the Movement's reason class from (`reasonClass`): the
 *   `people` area's `movementApplied` event and Movement history carry it.
 * - `referencePay` is compensation's own computation over `segments` and `fixedComponents`: base
 *   pay never says what counts as fixed pay (a flag of each Pay Element).
 * - `fixedComponentsKnown` is `false` when a fixed-pay line in force could not be valued (a rate
 *   of a base pay that is not monthly, a parameter that did not resolve): Reference Pay is then
 *   incomplete, never silently equal to base pay.
 *
 * `server/composition/worktime/` reads the function bonus of CLT art. 62, II from here: the
 * component of the Pay Element `function_premium`, as a fraction of base pay.
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Instant, LocalDate } from '../../../kernel/time';
import { type BasePaySegment, basePaySegments } from '../base/reads';
import type { PayUnit } from '../base/domain/base-pay';
import { fractionOfBase } from './domain/recurring';
import { linesOf } from './lines';

export interface FixedComponent {
  readonly elementCode: string;
  readonly amount: string;
  readonly currency: string;
  readonly payUnit: PayUnit;
  /** The share of base pay on the window's last day (`0.4000` for 40 %), when it can be said. */
  readonly fraction: string | null;
  readonly recurringId: Id;
}

export interface PayFactsView {
  readonly relationshipId: Id;
  readonly segments: readonly BasePaySegment[];
  readonly fixedComponents: readonly FixedComponent[];
  readonly fixedComponentsKnown: boolean;
}

export const payFacts = defineQuery('pay.payFacts', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, PayFactsView>> => {
  const to = LocalDate.parse(input.to);
  const ids = [...new Set(input.relationshipIds)];
  const segments = await basePaySegments(ctx, input);
  const lines = await linesOf(ctx, { relationshipIds: ids, from: to, to, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  return new Map(ids.map((relationshipId) => {
    const base = (segments.get(relationshipId) ?? []).find(segment => LocalDate.compare(segment.from, to) <= 0 && LocalDate.compare(to, segment.to) <= 0) ?? null;
    let known = true;
    const fixedComponents: FixedComponent[] = [];
    for (const line of lines.get(relationshipId) ?? []) {
      if (!line.fixedPay || line.elementKind !== 'earning') continue;
      const segment = line.segments.at(-1);
      if (!segment) continue;
      if (segment.valuation.state !== 'valued') {
        known = false;
        continue;
      }
      fixedComponents.push({
        elementCode: line.elementCode,
        amount: segment.valuation.amount,
        currency: segment.valuation.currency,
        payUnit: 'monthly',
        fraction: fractionOfBase(segment.terms, segment.valuation, base?.payUnit === 'monthly' ? base.amount : null),
        recurringId: line.recurringId,
      });
    }
    return [relationshipId, { relationshipId, segments: segments.get(relationshipId) ?? [], fixedComponents, fixedComponentsKnown: known }];
  }));
});
