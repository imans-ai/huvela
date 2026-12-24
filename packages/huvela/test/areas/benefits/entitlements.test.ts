import { expect, it } from 'vitest';
import { benefitLapseReviews, countBenefitDays, decideBenefitLapse, entitlements, publishPlanVersion, requestEnrolment, savePlan } from '../../../server/areas/benefits';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { addClause, approveClauseVersion, confirmApplicability, proposeApplicability, registerAgreement, setCompanyPolicy } from '../../../server/kernel/rules';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';

it('counts dates, respecting presential days and exclusions without counting a fixed month twice', () => {
  const monday = LocalDate.parse('2026-11-16');
  const tuesday = LocalDate.addDays(monday, 1);
  const wednesday = LocalDate.addDays(monday, 2);
  const dates = [
    { date: monday, working: true, presential: true, exclusions: [] },
    { date: tuesday, working: true, presential: false, exclusions: [] },
    { date: wednesday, working: true, presential: true, exclusions: ['vacation'] as const },
  ];
  expect(countBenefitDays('planned_presential_days', dates, ['vacation'])).toEqual({ quantity: 1, dates: [monday] });
  expect(countBenefitDays('calendar_days', dates, [])).toEqual({ quantity: 3, dates: [monday, tuesday, wednesday] });
  expect(countBenefitDays('fixed_monthly', dates, [])).toEqual({ quantity: 1, dates: [monday, tuesday, wednesday] });
  expect(countBenefitDays('manual', dates, [])).toBeNull();
});

it('holds the last confirmed collective value provisionally until a dated decision takes effect', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const { id: legalEntityId } = await createLegalEntity(t.ctx, { country: 'BR', currency: 'BRL', taxId: cnpjOf(fictionalCnpjRoot('benefits-lapse'), 1),
    timeZone: TimeZone.parse('America/Sao_Paulo'), legalName: 'Fictional Employer' });
  const day = LocalDate.parse;
  const start = day('2026-09-01');
  const end = day('2026-10-31');
  const from = day('2026-11-01');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId, start });
  await grantFor(t, t, { capabilities: ['huvela.benefits.manage', 'huvela.benefits.view', 'huvela.agreements.manage', 'huvela.agreements.confirm'] });
  const agreement = await registerAgreement(t.ctx, { title: 'Fictional agreement', instrument: 'cct', validFrom: start, validTo: end,
    parties: [{ role: 'worker_union', name: 'Sindicato fictício' }, { role: 'employer_union', name: 'Sindicato patronal fictício' }], scope: [{ legalEntityId }] });
  const withClause = await addClause(t.ctx, { agreementId: agreement.id, number: '1', title: 'Food', parameterKey: 'benefits.food_monthly_value',
    text: 'Valor mensal fictício.', value: { amount: '85', currency: 'BRL', unit: 'per_month' } });
  const clause = withClause.clauses[0]!;
  await approveClauseVersion(t.ctx, { versionId: clause.draft!.id });
  const proposed = await proposeApplicability(t.ctx, { agreementId: agreement.id, from: start, relationshipIds: [worker.relationshipId] });
  await confirmApplicability(t.ctx, { decisions: proposed.proposed.map(item => ({ decisionId: item.id, outcome: 'applies', evidence: 'Fictional agreement coverage reviewed.' })) });
  const plan = await savePlan(t.ctx, { name: 'Fictional food benefit', kind: 'food', delivery: 'card' });
  await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId, from: start, source: 'collective_clause', mode: 'hr_only', currency: 'BRL', counting: 'fixed_monthly',
    options: [{ code: 'standard', name: 'Standard', employer: '0', employee: '0', parameter: 'food_monthly_value' }] });
  await requestEnrolment(t.ctx, { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', date: start, channel: 'hr' });
  const scope = { relationshipId: worker.relationshipId, period: { from, to: LocalDate.endOfMonth(from) } };
  await expect(benefitLapseReviews(t.ctx, { legalEntityId })).resolves.toEqual([expect.objectContaining({ clauseId: clause.id, lapsedOn: from, decision: null })]);
  await expect(entitlements(t.ctx, scope)).resolves.toEqual([expect.objectContaining({ state: 'estimated', employer: { amount: '85.00', currency: 'BRL' },
    valuePin: expect.objectContaining({ provisional: expect.objectContaining({ requiresReview: true }) }) })]);
  const held = await decideBenefitLapse(t.ctx, { legalEntityId, clauseId: clause.id, decision: 'provisional_pending_successor', reviewOn: day('2026-12-01') }, { expectedVersion: 0 });
  await expect(entitlements(t.ctx, scope)).resolves.toEqual([expect.objectContaining({ valuePin: expect.objectContaining({ provisional: expect.objectContaining({ requiresReview: false }) }) })]);
  await decideBenefitLapse(t.ctx, { legalEntityId, clauseId: clause.id, decision: 'stop_from', from }, { expectedVersion: held.decision!.version });
  await expect(entitlements(t.ctx, scope)).resolves.toEqual([expect.objectContaining({ state: 'needs_review', reason: 'clause_stopped' })]);
});

it('values a monthly plan from its resolved parameter and retains its provenance', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.benefits.manage', 'huvela.benefits.view'] });
  const from = LocalDate.parse('2026-11-01');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
  const plan = await savePlan(t.ctx, { name: 'Fictional food benefit', kind: 'food', delivery: 'card' });
  await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId: legalEntityId!, from, source: 'policy', mode: 'hr_only', currency: 'EUR', counting: 'fixed_monthly',
    options: [{ code: 'standard', name: 'Standard', employer: '0', employee: '0', parameter: 'food_monthly_value' }] });
  await requestEnrolment(t.ctx, { relationshipId: worker.relationshipId, planId: plan.id, option: 'standard', date: from, channel: 'hr' });
  const scope = { relationshipId: worker.relationshipId, period: { from, to: LocalDate.endOfMonth(from) } };
  await expect(entitlements(t.ctx, scope)).resolves.toEqual([expect.objectContaining({ state: 'needs_review', reason: 'value_not_resolved' })]);
  await setCompanyPolicy(t.ctx, { legalEntityId: legalEntityId!, parameterKey: 'benefits.food_monthly_value', from, value: { amount: '75', currency: 'EUR', unit: 'per_month' } });
  await expect(entitlements(t.ctx, scope)).resolves.toEqual([expect.objectContaining({ state: 'estimated', employer: { amount: '75.00', currency: 'EUR' },
    valuePin: expect.objectContaining({ parameter: 'benefits.food_monthly_value', winner: expect.any(String) }) })]);
});
