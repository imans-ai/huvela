import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export const benefitDifferenceType = 'late.benefit_difference';

export interface BenefitDifferenceReview { readonly snapshotId: Id; readonly amount: string }

export interface BenefitDifference extends BenefitDifferenceReview {
  readonly currency: string;
  readonly elementId: Id;
  readonly classificationId: Id | null;
  readonly authorisationId: Id | null;
}

type Verify = (ctx: OperationContext, input: BenefitDifferenceReview & {
  legalEntityId: Id; relationshipId: Id; inputSetId: Id; targetFrom: LocalDate; targetTo: LocalDate;
}) => Promise<BenefitDifference | null>;

let verify: Verify | undefined;

export function registerBenefitDifferenceReview(adapter: Verify): void {
  verify = adapter;
}

export function verifyBenefitDifference(ctx: OperationContext, input: Parameters<Verify>[1]) {
  return verify?.(ctx, input);
}
