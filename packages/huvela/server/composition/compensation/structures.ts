/**
 * Composition registration of operation group `structures` of the `compensation` area: its subject
 * kinds, Rule Parameters and Grant-only capabilities, both packs' implementations of the
 * `compensation.payBasis` port and of the policy parameters, and what ties it to the areas it does
 * not import:
 *
 * - the fact group `pay_placement` with the `people` area's registry, and the Movement review
 *   `registerMovementReview('compensation', …)`, which warns and never blocks;
 * - the Collective Adjustment's row reviewer of the `pay` area (warnings only);
 * - the Request Type `compensation.off_cycle_pay_change` and the authority kind
 *   `compensation.off_cycle_change` (ADR 0175);
 * - the adapter of compensation's `payFacts` port over the `pay` area's `payFacts` read: a Pay Unit
 *   `monthly`, `hourly` or `annual` is the port's basis, the other units have none and are left out
 *   (not comparable), `variable_only` is commission-only pay; a segment's reason class is its
 *   Movement's. Reference Pay is base pay: the `pay` area classifies no fixed component yet, so
 *   `base_plus_fixed` includes none.
 *
 * Run at boot by `server/composition/compensation.ts`, in the group order.
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerPortImplementation } from '../../kernel/country';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { registerRuleImplementation } from '../../kernel/rules';
import type { LocalDate } from '../../kernel/time';
import {
  type BasePaySegment, type PayFactsPort, type ReferencePayReading, adjustmentPayReview, movementPayReview, offCycleAuthority, offCycleRequestType, payPlacementGroup,
  registerCompensationStructures, registerPayFacts,
} from '../../areas/compensation';
import { payFacts as payAreaFacts, registerAdjustmentRowReviewer } from '../../areas/pay';
import { movementReasonsOf, registerAuthorityKind, registerMovementReview } from '../../areas/people';
import { registerFactGroup } from '../../areas/people/ports';
import { brCompensationPolicies, brPayBasis } from '../../packs/br/compensation';
import { genericCompensationPolicies, genericPayBasis } from '../../packs/generic/compensation';

const BASES: Readonly<Record<string, BasePaySegment['basis']>> = { monthly: 'monthly', hourly: 'hourly', annual: 'annual' };

interface PaySegment {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: string;
  readonly movementId: Id | null;
}

/** A `pay` segment in the port's shape, or `null` when its unit has no comparable basis. */
function segmentOf(segment: PaySegment, reasonClass: string | null): BasePaySegment | null {
  if (segment.payUnit === 'variable_only') {
    return { from: segment.from, to: segment.to, amount: '0', currency: segment.currency ?? '', basis: 'monthly', arrangement: 'commission_only', movementId: segment.movementId, reasonClass };
  }
  const basis = BASES[segment.payUnit];
  if (!basis || segment.amount === null || segment.currency === null) return null;
  return { from: segment.from, to: segment.to, amount: segment.amount, currency: segment.currency, basis, arrangement: 'fixed', movementId: segment.movementId, reasonClass };
}

async function reasonClasses(ctx: OperationContext, segments: readonly PaySegment[]): Promise<ReadonlyMap<Id, string | null>> {
  const ids = [...new Set(segments.flatMap(segment => (segment.movementId ? [segment.movementId] : [])))];
  const reasons = await movementReasonsOf(ctx, { movementIds: ids });
  return new Map([...reasons].map(([id, reason]) => [id, reason?.reasonClass ?? null]));
}

/** Compensation's `payFacts` over the `pay` area's base pay. */
export const payFactsAdapter: PayFactsPort = {
  async basePay(ctx, input) {
    const views = await payAreaFacts(ctx, { relationshipIds: input.relationshipIds, from: input.from, to: input.to, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
    const all = [...views.values()].flatMap(view => view.segments);
    const classes = await reasonClasses(ctx, all);
    return new Map([...views].map(([id, view]) => [
      id,
      view.segments.flatMap((segment) => {
        const mapped = segmentOf(segment, segment.movementId ? classes.get(segment.movementId) ?? null : null);
        return mapped ? [mapped] : [];
      }),
    ]));
  },
  async referencePay(ctx, input) {
    const views = await payAreaFacts(ctx, { relationshipIds: input.relationshipIds, from: input.date, to: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
    const out = new Map<Id, ReferencePayReading>();
    for (const id of input.relationshipIds) {
      const segment = views.get(id)?.segments[0];
      const mapped = segment ? segmentOf(segment, null) : null;
      out.set(id, mapped
        ? { status: 'known', amount: mapped.amount, currency: mapped.currency, basis: mapped.basis, arrangement: mapped.arrangement, includedComponents: [], asKnownAt: input.asKnownAt ?? null }
        : { status: 'missing' });
    }
    return out;
  },
};

export function register(): void {
  registerCompensationStructures();
  registerPortImplementation(brPayBasis, genericPayBasis);
  registerRuleImplementation(...brCompensationPolicies, ...genericCompensationPolicies);
  registerFactGroup(payPlacementGroup);
  registerMovementReview('compensation', movementPayReview);
  registerAdjustmentRowReviewer({ key: 'compensation.range_review', review: adjustmentPayReview });
  registerRequestType(offCycleRequestType);
  registerAuthorityKind(offCycleAuthority);
  registerPayFacts(payFactsAdapter);
}
