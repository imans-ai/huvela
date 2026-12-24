import { expect } from 'vitest';
import invoices from '../../../server/api/huvela/ui/benefits/invoice-variances/[invoiceId].get';
import mine from '../../../server/api/huvela/ui/benefits/me/index.get';
import transport from '../../../server/api/huvela/ui/benefits/me/transport.post';
import { invoiceVariances, publishPlanVersion, reconcileProviderInvoice, requestEnrolment, savePlan } from '../../../server/areas/benefits';
import { createExternalParty } from '../../../server/areas/people';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, linkFor, testLegalEntities } from '../../support';

const from = LocalDate.parse('2024-01-01');

describeAccessCases({
  name: 'POST /api/huvela/ui/benefits/me/transport',
  route: transport,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Fictional commuter', legalEntityId: legalEntityId!, start: from });
    await linkFor(t, t, worker.personId);
    return { method: 'POST', body: { relationshipId: worker.relationshipId, from, state: 'waives', lines: [], presentialDays: [] } };
  },
});

const arrangeInvoice = async (t: TestContext, subject: { legalEntityId: Id; relationshipId: Id }) => {
  const plan = await savePlan(t.ctx, { name: 'Fictional meal plan', kind: 'meal', delivery: 'card' });
  const { id: providerId } = await createExternalParty(t.ctx, { type: 'organization', name: 'Fictional Provider', country: 'PT', roles: ['provider'] });
  await publishPlanVersion(t.ctx, { planId: plan.id, legalEntityId: subject.legalEntityId, providerId, from, source: 'policy', mode: 'hr_only', counting: 'fixed_monthly',
    currency: 'EUR', options: [{ code: 'standard', name: 'Standard', employer: '15', employee: '0' }] });
  await requestEnrolment(t.ctx, { relationshipId: subject.relationshipId, planId: plan.id, option: 'standard', date: LocalDate.addDays(from, 1), channel: 'hr' });
  const invoice = await reconcileProviderInvoice(t.ctx, { providerId, legalEntityId: subject.legalEntityId, reference: 'DEMO-INVOICE', from, lines: [] });
  const [variance] = await invoiceVariances(t.ctx, { invoiceId: invoice.id });
  return { request: { params: { invoiceId: invoice.id } }, markers: [variance!.id] };
};

describeAccessCases({
  name: 'GET /api/huvela/ui/benefits/invoice-variances/[invoiceId]',
  route: invoices,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
    return (await arrangeInvoice(t, { legalEntityId: legalEntityId!, relationshipId: worker.relationshipId })).request;
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: { capability: 'huvela.benefits.view', expect: 'absent', arrange: arrangeInvoice },
  dataClasses: { capability: 'huvela.benefits.view', classes: ['payroll_financial'], fields: ['kind', 'resolution'], arrange: arrangeInvoice },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/benefits/me',
  route: mine,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
    await linkFor(t, t, worker.personId);
    return {};
  },
  anotherOrganization: response => expect(response.body).toEqual({ relationships: [] }),
  selfOnly: { capability: 'huvela.benefits.self', expect: 'absent', arrange: async (_t, subject) => ({ request: {}, markers: [subject.relationshipId] }) },
});
