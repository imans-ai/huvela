/**
 * The requisition form's state and how it becomes the route's input (pure; tested under
 * `test/client/`): empty texts are no value, an amount typed with a decimal comma is read as one,
 * a budget is sent only with its currency and period, and a requisition that is not a replacement
 * replaces nobody.
 */
import type { PayPeriod, RequisitionDetail, RequisitionKind } from './types';

export interface RequisitionFormState {
  title: string;
  justification: string;
  legalEntityId: string;
  establishmentId: string;
  unitId: string;
  jobId: string;
  kind: RequisitionKind;
  costCentreId: string;
  slots: number;
  budgetMin: string;
  budgetMax: string;
  currency: string;
  payPeriod: PayPeriod;
  standing: boolean;
  validUntil: string;
  replacesRelationshipIds: string[];
}

export function emptyForm(): RequisitionFormState {
  return {
    title: '',
    justification: '',
    legalEntityId: '',
    establishmentId: '',
    unitId: '',
    jobId: '',
    kind: 'new',
    costCentreId: '',
    slots: 1,
    budgetMin: '',
    budgetMax: '',
    currency: '',
    payPeriod: 'month',
    standing: false,
    validUntil: '',
    replacesRelationshipIds: [],
  };
}

/** The form filled from a requisition, for an edit or an amendment. */
export function formOf(detail: RequisitionDetail): RequisitionFormState {
  return {
    title: detail.title,
    justification: detail.justification ?? '',
    legalEntityId: detail.legalEntity.id,
    establishmentId: detail.establishment?.id ?? '',
    unitId: detail.unit.id,
    jobId: detail.job.id,
    kind: detail.kind,
    costCentreId: detail.costCentre?.id ?? '',
    slots: detail.slots.live,
    budgetMin: detail.budget?.min ?? '',
    budgetMax: detail.budget?.max ?? '',
    currency: detail.budget?.currency ?? '',
    payPeriod: detail.budget?.payPeriod ?? 'month',
    standing: detail.standing,
    validUntil: detail.validUntil ?? '',
    replacesRelationshipIds: detail.slotLines.flatMap(line => (line.replaces && line.replaces !== 'hidden' ? [line.replaces.relationshipId] : [])),
  };
}

const value = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** The decimal a person typed, with a comma or a point, as the route expects it (`2500.50`). */
export function decimalOf(text: string): string | null {
  const trimmed = text.trim().replace(/\s/g, '');
  if (trimmed === '') return null;
  const normalised = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed;
  return normalised;
}

/** The terms the route takes. */
export function termsInput(form: RequisitionFormState) {
  const min = decimalOf(form.budgetMin);
  const max = decimalOf(form.budgetMax);
  const budget = min !== null || max !== null;
  return {
    title: form.title.trim(),
    justification: value(form.justification),
    legalEntityId: form.legalEntityId,
    establishmentId: value(form.establishmentId),
    unitId: form.unitId,
    jobId: form.jobId,
    kind: form.kind,
    costCentreId: value(form.costCentreId),
    slots: Number(form.slots),
    budgetMin: min,
    budgetMax: max,
    currency: budget ? value(form.currency)?.toUpperCase() ?? null : null,
    payPeriod: budget ? form.payPeriod : null,
    standing: form.standing,
    validUntil: value(form.validUntil),
    replacesRelationshipIds: form.kind === 'replacement' ? form.replacesRelationshipIds : [],
  };
}
