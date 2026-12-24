import { expect, it } from 'vitest';
import { newId } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { brVariableRules } from '../../../server/packs/br/compensation/variable';

const date = LocalDate.parse;

// Lei 10.101/2000 arts. 2 and 3. Quarter/advance interpretation and notice evidence await specialist validation.
it('requires a negotiated instrument and refuses safety metrics and early payment', () => {
  const from = date('2026-01-01');
  const to = date('2026-06-30');
  const plan = { kind: 'profit_sharing', classification: { nature: 'profit_sharing' }, from, to, payments: [date('2026-07-01')], categories: [], excludeLeavers: false } as const;
  const instrument = { kind: 'joint_committee', parties: ['Empresa', 'Comissão'], signedOn: date('2026-04-02'), from, to, rulesDocument: newId(), filingEvidence: newId(), unionRepresentative: 'Representante' } as const;
  expect(brVariableRules.reviewPlanVersion({ ...plan, instrument: null }).errors).toContain('plr_instrument_required');
  expect(brVariableRules.reviewPlanVersion({ ...plan, instrument }).errors).toEqual([]);
  expect(brVariableRules.reviewPlanVersion({ ...plan, instrument, payments: [date('2026-04-01'), date('2026-06-30')], categories: ['health_safety'] }).errors).toEqual(['payment_before_signature', 'plr_signature_90_days', 'plr_health_safety_measure']);
});

it('checks cross-year spacing and civil-year frequency separately', () => {
  expect(brVariableRules.reviewAwardRun({ nature: 'profit_sharing', payment: date('2026-01-01'), otherPayments: [date('2025-12-04')] }).errors).toEqual(['plr_payment_interval']);
  expect(brVariableRules.reviewAwardRun({ nature: 'profit_sharing', payment: date('2026-09-01'), otherPayments: [date('2026-01-01'), date('2026-04-01')] }).errors).toEqual(['plr_payment_frequency']);
  expect(brVariableRules.reviewAwardRun({ nature: 'profit_sharing', payment: date('2026-04-01'), otherPayments: [date('2026-01-01')] }).errors).toEqual([]);
});
