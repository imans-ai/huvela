import { getLegalEntity } from '../../../kernel/structure';
import type { ContractTermsInput } from '../../people';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { groupErrors } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import type { PayPeriod } from '../requisitions/domain/terms';
import { type PayRangeSnapshot, payRangeFor } from '../requisitions/ports';
import type { RequisitionRow, SlotRow } from '../requisitions/requisitions';

export const { refuse, noPermission } = groupErrors('offers');
export const MANAGE = 'huvela.recruiting.offers_manage';
export const AUTHORIZE = 'huvela.recruiting.offers_authorize';
export const PAGE = '/huvela/recruiting/offers';

export interface OfferInput {
  readonly amount: string;
  readonly start: LocalDate;
  readonly expiresOn: LocalDate;
  readonly contractTerms?: ContractTermsInput | null;
  readonly extras?: string | null;
  readonly conditions?: string | null;
}

export interface OfferTerms {
  readonly amount: string;
  readonly start: LocalDate;
  readonly expiresOn: LocalDate;
  readonly contractTerms: ContractTermsInput | null;
  readonly extras: string | null;
  readonly conditions: string | null;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly positionId: Id | null;
  readonly costCentreId: Id | null;
  readonly kind: RequisitionRow['relationshipKind'];
  readonly currency: string;
  readonly payPeriod: PayPeriod;
  readonly range: PayRangeSnapshot | null;
}

export function requiredReason(value: string | null | undefined): string {
  const reason = value?.trim();
  if (!reason || reason.length > 2000) throw refuse('invalid_input', 'reason_required', ['reason']);
  return reason;
}

function compare(a: string, b: string, currency: string): number {
  return Money.parse(a, currency).compare(Money.parse(b, currency));
}

export function checkBudget(terms: OfferTerms, req: RequisitionRow): void {
  if (req.budgetMax === null) return;
  if (req.currency !== terms.currency || req.payPeriod !== terms.payPeriod) throw refuse('domain_rule_violated', 'budget_changed');
  if (compare(terms.amount, req.budgetMax, terms.currency) > 0) throw refuse('domain_rule_violated', 'above_budget', ['amount']);
}

export function rangePosition(terms: OfferTerms): 'below' | 'inside' | 'above' | 'unknown' {
  const { range, currency, payPeriod, amount } = terms;
  if (!range || range.currency !== currency || range.payPeriod !== payPeriod) return 'unknown';
  if (compare(amount, range.min, currency) < 0) return 'below';
  return compare(amount, range.max, currency) > 0 ? 'above' : 'inside';
}

export function needsApproval(before: OfferTerms, after: OfferTerms): boolean {
  return after.currency !== before.currency || after.payPeriod !== before.payPeriod
    || compare(after.amount, before.amount, after.currency) > 0 || after.kind !== before.kind
    || after.legalEntityId !== before.legalEntityId || after.jobId !== before.jobId
    || Number(after.contractTerms?.weeklyHours ?? 0) !== Number(before.contractTerms?.weeklyHours ?? 0);
}

export async function shapeTerms(ctx: OperationContext, req: RequisitionRow, slot: SlotRow, input: OfferInput, offeredOn = recruitingToday(ctx)): Promise<OfferTerms> {
  const { legalEntityId, establishmentId, unitId, jobId, costCentreId, relationshipKind: kind } = req;
  const currency = req.currency ?? (await getLegalEntity(ctx, { id: legalEntityId })).currency;
  const payPeriod = req.payPeriod ?? 'month';
  let amount: string;
  try {
    amount = Money.parse(input.amount, currency).toDecimalString();
    if (compare(amount, '0', currency) <= 0) throw new RangeError('non-positive pay');
  }
  catch {
    throw refuse('invalid_input', 'amount_invalid', ['amount']);
  }
  const start = LocalDate.parse(input.start);
  const expiresOn = LocalDate.parse(input.expiresOn);
  if (LocalDate.isBefore(expiresOn, offeredOn) || LocalDate.isBefore(start, expiresOn)) throw refuse('invalid_input', 'expiry_invalid', ['expiresOn']);
  if ((input.extras?.length ?? 0) > 2000 || (input.conditions?.length ?? 0) > 2000) throw refuse('invalid_input', 'offer_text_too_long');
  const terms: OfferTerms = {
    amount, currency, payPeriod, start, expiresOn, legalEntityId, establishmentId, unitId, jobId, costCentreId, kind,
    positionId: slot.positionId,
    contractTerms: input.contractTerms ?? null,
    extras: input.extras?.trim() || null,
    conditions: input.conditions?.trim() || null,
    range: await payRangeFor(ctx, { legalEntityId, establishmentId, jobId, relationshipKind: kind, on: start }),
  };
  checkBudget(terms, req);
  return terms;
}
