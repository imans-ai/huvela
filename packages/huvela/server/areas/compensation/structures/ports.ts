/**
 * Ports declared by operation group `structures` of the `compensation` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs and other areas' composition files import.
 *
 * - `payFacts`: base pay and Reference Pay, owned by the `pay` area. `compensation` does not import
 *   `pay`: the adapter over `pay.payFacts` is registered from `server/composition/`. With none
 *   registered every answer is `pay_unsupported`, and every pay-dependent screen says
 *   "pay not recorded". Compensation never keeps a second pay store.
 * - `compensation.payBasis`, a Country Pack port: the monthly divisor a pack proposes for a weekly
 *   number of hours (Brazil: 220 for 44) and the payments in a year (generic: 12).
 * - The policy Rule Parameters: typed values resolved through the `rules` kernel, from a Company
 *   Policy, a Collective Agreement clause or an individual agreement, with provenance.
 * - The outbox events of the group (references only).
 */
import { z } from 'zod';
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { defineRuleParameter } from '../../../kernel/rules';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { PayBasis, ReferenceMeasure } from './schema';

// ---------------------------------------------------------------------------------------------
// payFacts (answered by the `pay` area through an adapter in composition)

/** One dated segment of a relationship's base pay. Amounts are decimal strings. */
export interface BasePaySegment {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly amount: string;
  readonly currency: string;
  readonly basis: PayBasis;
  /** `commission_only` pay has no compa-ratio. */
  readonly arrangement: 'fixed' | 'commission_only' | 'mixed';
  readonly movementId: Id | null;
  readonly reasonClass: string | null;
}

/** A relationship's Reference Pay on a date, at the contract's basis, with what it includes. */
export type ReferencePayReading
  = | {
    readonly status: 'known';
    readonly amount: string;
    readonly currency: string;
    readonly basis: PayBasis;
    readonly arrangement: BasePaySegment['arrangement'];
    /** The fixed recurring elements included under `base_plus_fixed`. */
    readonly includedComponents: readonly string[];
    readonly asKnownAt: Instant | null;
  }
  | { readonly status: 'missing' };

export interface PayFactsPort {
  basePay(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, readonly BasePaySegment[]>>;
  referencePay(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate; measure: ReferenceMeasure; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, ReferencePayReading>>;
}

/** What `payFacts()` answers: the registered handler, or `unsupported` until one exists. */
export type PayFacts = { readonly status: 'supported'; readonly port: PayFactsPort } | { readonly status: 'unsupported' };

let payFactsHandler: PayFactsPort | null = null;

/**
 * Registers the adapter over the `pay` area's base pay, from `server/composition/`. A second
 * registration replaces the first; returns the unregistration, for tests.
 */
export function registerPayFacts(port: PayFactsPort): () => void {
  payFactsHandler = port;
  return () => {
    if (payFactsHandler === port) payFactsHandler = null;
  };
}

/** The pay facts, or `unsupported` while no area answers them. */
export const payFacts = (): PayFacts => (payFactsHandler ? { status: 'supported', port: payFactsHandler } : { status: 'unsupported' });

// ---------------------------------------------------------------------------------------------
// compensation.payBasis (Country Pack port)

export interface PayBasisPort {
  /** The monthly divisor the pack proposes for a full-time week, as a decimal string, or `null` when the Organization must enter it. */
  monthlyDivisor(weeklyHours: string, on: LocalDate): string | null;
  /** The salary payments in a year the pack assumes (Brazil 13 with the 13th; generic 12). */
  paymentsPerYear(on: LocalDate): number;
}

export const payBasisPort = definePort<PayBasisPort>({
  name: 'compensation.payBasis',
  statutory: false,
  labelKey: 'huvela.compensation.ports.pay_basis',
});

// ---------------------------------------------------------------------------------------------
// Policy Rule Parameters

/** The highest Range Position a hire may land at without an exception (0.5 is the midpoint). */
export const hireMaxRangePosition = defineRuleParameter({
  key: 'compensation.hire_max_range_position',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.compensation.policies.parameters.hire_max_range_position',
});

/** The smallest increase a promotion should carry (0.05 is 5%). */
export const promotionMinIncrease = defineRuleParameter({
  key: 'compensation.promotion_min_increase',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.compensation.policies.parameters.promotion_min_increase',
});

/** The largest increase a promotion may carry without an exception. */
export const promotionMaxIncrease = defineRuleParameter({
  key: 'compensation.promotion_max_increase',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.compensation.policies.parameters.promotion_max_increase',
});

/** Whether a promotion lands at least at the new range's minimum. */
export const promotionLandsAtRangeMinimum = defineRuleParameter({
  key: 'compensation.promotion_lands_at_range_minimum',
  type: 'boolean',
  unit: 'none',
  labelKey: 'huvela.compensation.policies.parameters.promotion_lands_at_range_minimum',
});

/** What happens to pay above the maximum: the codes of `RED_CIRCLE_TREATMENTS`, by position. */
export const redCircleTreatment = defineRuleParameter({
  key: 'compensation.red_circle_treatment',
  type: 'integer',
  unit: 'count',
  labelKey: 'huvela.compensation.policies.parameters.red_circle_treatment',
});

/** The increase above which an off-cycle change needs the budget authority's stage. */
export const exceptionIncreaseThreshold = defineRuleParameter({
  key: 'compensation.exception_increase_threshold',
  type: 'rate',
  unit: 'fraction',
  labelKey: 'huvela.compensation.policies.parameters.exception_increase_threshold',
});

/** `compensation.red_circle_treatment` as an integer: 0 allow, 1 freeze, 2 lump sum. */
export const RED_CIRCLE_TREATMENTS = ['allow', 'freeze', 'lump_sum'] as const;
export type RedCircleTreatment = (typeof RED_CIRCLE_TREATMENTS)[number];

/** Every policy parameter of compensation, in the order the policies page shows them. */
export const COMPENSATION_POLICIES = [
  hireMaxRangePosition,
  promotionMinIncrease,
  promotionMaxIncrease,
  promotionLandsAtRangeMinimum,
  redCircleTreatment,
  exceptionIncreaseThreshold,
] as const;

// ---------------------------------------------------------------------------------------------
// Events (references only)

/** A structure version was published or corrected, taking effect on `validFrom`. */
export const structureVersionPublished = defineEventType('compensation.structureVersion.published.v1', z.object({
  structureId: Id.schema,
  validFrom: LocalDate.schema,
  kind: z.enum(['change', 'correction']),
}));

/** A Job Grade Mapping changed from `effectiveDate`: comparisons and worklists move, contractual pay never does. */
export const gradeMappingChanged = defineEventType('compensation.gradeMapping.changed.v1', z.object({
  jobId: Id.schema,
  legalEntityId: Id.schema.nullable(),
  effectiveDate: LocalDate.schema,
}));
