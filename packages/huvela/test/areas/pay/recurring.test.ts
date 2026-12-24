/**
 * Operation groups `recurring` and `authorisations` of the `pay` area through the entry point (ADR
 * 0051): contractual Recurring Pay Elements as the fact group `pay.recurring` written by Movements
 * (several rows per Movement), operational lines written by commands and resting on Deduction
 * Authorisations, the legal basis refused when missing, an opposition that stops a deduction from
 * its day, `payFacts` with the function bonus, `payrollInputs` with the new facts, typed refusals,
 * audit events, version conflicts and the access cases as data.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  changeRecurring, endRecurring, payFacts, payRecordsOf, payrollInputs, paySchedules, recordAuthorisation, recordOpposition, recurringGroup, recurringLines,
  recurringList, revokeAuthorisation, savePayee, startRecurring, withdrawOpposition,
} from '../../../server/areas/pay';
import { privacy as recurringPrivacy } from '../../../server/areas/pay/recurring/privacy';
import { privacy as authorisationsPrivacy } from '../../../server/areas/pay/authorisations/privacy';
import { payOpposition } from '../../../server/areas/pay/authorisations/schema';
import { registeredFunctionBonusSource } from '../../../server/areas/worktime/arrangements/ports';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { addClause, approveClauseVersion, registerAgreement } from '../../../server/kernel/rules';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { eq } from 'drizzle-orm';
import recordsRoute from '../../../server/api/huvela/ui/pay/persons/[personId]/records.get';
import authorisationsRoute from '../../../server/api/huvela/ui/pay/authorisations.get';
import oppositionsRoute from '../../../server/api/huvela/ui/pay/oppositions.get';
import recurringRoute from '../../../server/api/huvela/ui/pay/recurring.get';
import { type TestContext, auditEventsOf, describeAccessCases, expectImmutable, testLegalEntities } from '../../support';
import { day, element, findingsOf, hire, move, realPeople, registerPayDefaults, world } from './records-world';

beforeAll(() => {
  registerPayDefaults();
});

afterAll(() => {
  vi.restoreAllMocks();
});

const actions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);

describe('contractual Recurring Pay Elements are a fact group written by Movements', () => {
  it('a hire carries the set; a pay change changes one element and starts another, writing one row each, recorded on the Movement', async () => {
    const { t, br } = await world();
    const premium = await element(t, 'function_premium');
    const seniority = await element(t, 'seniority_premium');
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02', facts: { 'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'rate_of_base', rate: '0.40' } }] } } });

    const lines = (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-11-01'), to: day('2026-11-30') })).get(hired.id)!;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ elementCode: 'function_premium', channel: 'movement', origin: 'movement', stopped: null });
    expect(lines[0]!.segments.map(segment => [segment.from, segment.to, segment.valuation])).toEqual([
      ['2026-11-01', '2026-11-30', expect.objectContaining({ state: 'valued', amount: '1400.00', currency: 'BRL' })],
    ]);
    expect(lines[0]!.segments[0]!.movementId).toBe(hired.movementId);

    const applied = await move(t.ctx, {
      hired,
      country: 'BR',
      effectiveDate: '2026-11-10',
      reasonCode: 'adjustment',
      changes: {
        'base_pay': { amount: '3500.00', payUnit: 'monthly' },
        'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'rate_of_base', rate: '0.45' } }, { elementId: seniority, terms: { kind: 'rate_of_base', rate: '0.05' } }] },
      },
    });
    const writtenOf = defineQuery('test.payRecurringWritten', async (ctx, id: Id) => (await ctx.tx.select({ written: peopleMovement.written }).from(peopleMovement).where(eq(peopleMovement.id, id)))[0]);
    const stored = await writtenOf(t.ctx, applied.id);
    expect((stored!.written as Record<string, readonly Id[]>)['pay.recurring']).toHaveLength(2);
    const after = (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-11-01'), to: day('2026-11-30') })).get(hired.id)!;
    const byCode = new Map(after.map(line => [line.elementCode, line]));
    expect(byCode.get('function_premium')!.segments.map(segment => [segment.from, segment.to, segment.terms])).toEqual([
      ['2026-11-01', '2026-11-09', { kind: 'rate_of_base', rate: '0.40' }],
      ['2026-11-10', '2026-11-30', { kind: 'rate_of_base', rate: '0.45' }],
    ]);
    expect(byCode.get('seniority_premium')!.segments.map(segment => [segment.from, segment.valuation.state === 'valued' ? segment.valuation.amount : null])).toEqual([['2026-11-10', '175.00']]);

    // Leaving an element out of the set ends it; a set without `elements` keeps what is in force.
    await move(t.ctx, { hired, country: 'BR', effectiveDate: '2026-12-01', reasonCode: 'adjustment', changes: { 'base_pay': { amount: '3500.00', payUnit: 'monthly' }, 'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'rate_of_base', rate: '0.45' } }] } } });
    const december = (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-12-01'), to: day('2026-12-31') })).get(hired.id)!;
    expect(december.map(line => line.elementCode)).toEqual(['function_premium']);
    const readGroup = defineQuery('test.payRecurringRead', async (ctx, input: { relationshipId: Id }) => (await recurringGroup.read(ctx, { relationshipIds: [input.relationshipId], date: day('2026-12-02') })).get(input.relationshipId));
    const reading = await readGroup(t.ctx, { relationshipId: hired.id });
    expect(reading).toMatchObject({ state: 'known', value: { elements: [{ elementId: premium, code: 'function_premium', terms: { kind: 'rate_of_base', rate: '0.45' } }] } });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.recurring_terms.changed']));
  });

  it('refuses in the Movement an element changed by commands, one it does not allow and terms of the wrong kind, each on its field', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const alimony = await element(t, 'alimony');
    const danger = await element(t, 'danger_premium');
    const keys = async (elements: unknown) => (await findingsOf(t.ctx, { hired, country: 'BR', effectiveDate: '2026-11-10', reasonCode: 'adjustment', changes: { 'base_pay': { amount: '3500.00', payUnit: 'monthly' }, 'pay.recurring': { elements } } }))
      .filter(finding => finding.group === 'pay.recurring').map(finding => [finding.field.join('.'), finding.labelKey.split('.').at(-1)]);
    expect(await keys([{ elementId: alimony, terms: { kind: 'fixed_amount', amount: '100' } }])).toEqual([['elements.0.elementId', 'command_channel']]);
    expect(await keys([{ elementId: danger, terms: { kind: 'fixed_amount', amount: '100' } }])).toEqual([['elements.0.terms.kind', 'calculation_not_allowed']]);
    expect(await keys([{ elementId: danger, terms: { kind: 'rate_of_base', rate: '0.3' } }, { elementId: danger, terms: { kind: 'rate_of_base', rate: '0.3' } }])).toEqual([['elements.1.elementId', 'element_twice']]);
    expect(await keys([{ elementId: '00000000-0000-4000-8000-000000000000', terms: {} }])).toEqual([['elements.0.elementId', 'element_unknown']]);
    // A transfer may not carry the group (hire, pay change and job change only).
    const transfer = await findingsOf(t.ctx, { hired, country: 'BR', type: 'transfer', effectiveDate: '2026-11-10', changes: { 'pay.recurring': { elements: [] } } });
    expect(transfer.map(finding => finding.labelKey)).toContain('huvela.people.relationships_core.errors.group_not_allowed');
  });

  it('gives compensation the fixed-pay components with their share of base pay, which worktime reads as the function bonus', async () => {
    const { t, br } = await world();
    const premium = await element(t, 'function_premium');
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02', facts: { 'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'fixed_amount', amount: '1050.00' } }] } } });
    const plain = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const facts = await payFacts(t.ctx, { relationshipIds: [hired.id, plain.id], from: day('2026-11-01'), to: day('2026-11-30') });
    expect(facts.get(hired.id)).toMatchObject({ fixedComponentsKnown: true, fixedComponents: [{ elementCode: 'function_premium', amount: '1050.00', currency: 'BRL', fraction: '0.3000' }] });
    expect(facts.get(plain.id)).toMatchObject({ fixedComponentsKnown: true, fixedComponents: [] });
    const bonus = registeredFunctionBonusSource();
    expect(bonus).not.toBeNull();
    const read = defineQuery('test.payFunctionBonus', async (ctx, input: { relationshipId: Id }) => bonus!(ctx, { relationshipId: input.relationshipId, date: day('2026-11-15') }));
    expect(await read(t.ctx, { relationshipId: hired.id })).toEqual({ fraction: '0.3000' });
    expect(await read(t.ctx, { relationshipId: plain.id })).toEqual({ fraction: '0' });
  });
});

describe('operational lines rest on Deduction Authorisations', () => {
  async function court(t: TestContext, relationshipId: Id) {
    const order = await recordAuthorisation(t.ctx, { relationshipId, basis: 'court_order', evidenceDocumentId: '00000000-0000-4000-8000-0000000000aa' as Id, reference: 'Processo 1 (fictício)', validFrom: day('2026-01-01') });
    return savePayee(t.ctx, { authorisationId: order.id, name: 'Beneficiária Fictícia', scheme: 'br_pix', details: { keyKind: 'email', key: 'beneficiaria@exemplo.example' } }, { expectedVersion: order.version });
  }

  it('refuses an authorisation without a basis or without its evidence, and records one with its audit event', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    await expect(recordAuthorisation(t.ctx, { relationshipId: hired.id, basis: '' as never, validFrom: day('2026-01-01') })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['basis'] }] } });
    await expect(recordAuthorisation(t.ctx, { relationshipId: hired.id, basis: 'court_order', validFrom: day('2026-01-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.pay.authorisations.errors.evidence_required', details: { issues: [{ path: ['evidenceDocumentId'] }, { path: ['reference'] }] } });
    const recorded = await court(t, hired.id);
    expect(recorded).toMatchObject({ basis: 'court_order', state: 'active', payee: { name: 'Beneficiária Fictícia', masked: 'Pix b•••@exemplo.example' } });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.authorisation.recorded', 'pay.payee.recorded']));
  });

  it('refuses a deduction line without an active authorisation of the same relationship whose basis fits its origin', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const other = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const alimony = await element(t, 'alimony');
    const premium = await element(t, 'function_premium');
    const order = await court(t, hired.id);
    const start = (input: Partial<Parameters<typeof startRecurring>[1]>) => startRecurring(t.ctx, {
      relationshipId: hired.id, elementId: alimony, origin: 'court_order', terms: { kind: 'fixed_amount', amount: '450' }, from: day('2026-02-01'), decisionRef: 'Ofício 1', ...input,
    });
    await expect(start({ authorisationId: null })).rejects.toMatchObject({ details: { rule: 'authorisation_required' } });
    await expect(start({ relationshipId: other.id, authorisationId: order.id })).rejects.toMatchObject({ details: { rule: 'authorisation_other' } });
    await expect(start({ authorisationId: order.id, from: day('2025-12-01') })).rejects.toMatchObject({ details: { rule: 'authorisation_inactive' } });
    await expect(start({ authorisationId: order.id, origin: 'manual', reason: 'x' })).rejects.toMatchObject({ details: { rule: 'origin_basis_mismatch' } });
    await expect(start({ authorisationId: order.id, decisionRef: null })).rejects.toMatchObject({ details: { rule: 'decision_required' } });
    await expect(start({ elementId: premium, authorisationId: null })).rejects.toMatchObject({ details: { rule: 'movement_channel' } });
    const line = await start({ authorisationId: order.id });
    expect(line).toMatchObject({ elementCode: 'alimony', channel: 'command', origin: 'court_order', terms: { kind: 'fixed_amount', amount: '450' }, decisionRef: 'Ofício 1' });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.recurring_element.started', 'pay.recurring_terms.changed']));
  });

  it('changes and ends a line from a day (send its version), and refuses a change that changes nothing', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const alimony = await element(t, 'alimony');
    const order = await court(t, hired.id);
    const line = await startRecurring(t.ctx, { relationshipId: hired.id, elementId: alimony, origin: 'court_order', terms: { kind: 'fixed_amount', amount: '450' }, from: day('2026-02-01'), authorisationId: order.id, decisionRef: 'Ofício 1' });
    await expect(changeRecurring(t.ctx, { recurringId: line.id, terms: { kind: 'fixed_amount', amount: '450.00' }, from: day('2026-05-01') }, { expectedVersion: line.version })).rejects.toMatchObject({ details: { rule: 'nothing_changes' } });
    const changed = await changeRecurring(t.ctx, { recurringId: line.id, terms: { kind: 'fixed_amount', amount: '500' }, from: day('2026-05-01') }, { expectedVersion: line.version });
    await expect(changeRecurring(t.ctx, { recurringId: line.id, terms: { kind: 'fixed_amount', amount: '520' }, from: day('2026-06-01') }, { expectedVersion: line.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(endRecurring(t.ctx, { recurringId: line.id, from: day('2026-09-01'), reason: ' ' }, { expectedVersion: changed.version })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await endRecurring(t.ctx, { recurringId: line.id, from: day('2026-09-01'), reason: 'Ofício de exoneração' }, { expectedVersion: changed.version });
    const lines = (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-04-01'), to: day('2026-09-30') })).get(hired.id)!;
    expect(lines[0]!.segments.map(segment => [segment.from, segment.to, segment.valuation.state === 'valued' ? segment.valuation.amount : null])).toEqual([
      ['2026-04-01', '2026-04-30', '450.00'],
      ['2026-05-01', '2026-08-31', '500.00'],
    ]);
  });

  it('stops a deduction from the day its authorisation is revoked, and while a third party it pays has no Payee', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const credit = await element(t, 'worker_credit_instalment');
    const loan = await recordAuthorisation(t.ctx, { relationshipId: hired.id, basis: 'government_instruction', evidenceDocumentId: '00000000-0000-4000-8000-0000000000bb' as Id, reference: 'Contrato 9', validFrom: day('2026-01-01') });
    await startRecurring(t.ctx, { relationshipId: hired.id, elementId: credit, origin: 'government_instruction', terms: { kind: 'fixed_amount', amount: '186.40' }, from: day('2026-01-01'), authorisationId: loan.id, decisionRef: 'Relatório 2026-01' });
    const read = async () => (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-03-01'), to: day('2026-03-31') })).get(hired.id)![0]!;
    expect(await read()).toMatchObject({ stopped: 'payee_missing', segments: [] });
    const named = await savePayee(t.ctx, { authorisationId: loan.id, name: 'Banco Fictício S.A.' }, { expectedVersion: loan.version });
    expect((await read()).segments).toHaveLength(1);
    await revokeAuthorisation(t.ctx, { authorisationId: loan.id, from: day('2026-03-16'), reason: 'Contrato quitado' }, { expectedVersion: named.version });
    expect(await read()).toMatchObject({ stopped: 'authorisation_inactive', segments: [{ from: '2026-03-01', to: '2026-03-15' }] });
  });

  it('an opposition, recorded in one step, stops the clause\'s deduction from the day it was received; its records are immutable', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const contribution = await element(t, 'assistential_contribution');
    const { agreementId, clauseVersionId } = await clause(t, br);
    const levy = await recordAuthorisation(t.ctx, { relationshipId: hired.id, basis: 'collective_clause', agreementId, clauseVersionId, validFrom: day('2026-01-01') });
    await startRecurring(t.ctx, { relationshipId: hired.id, elementId: contribution, origin: 'collective_clause', terms: { kind: 'fixed_amount', amount: '30' }, from: day('2026-01-01'), authorisationId: levy.id, decisionRef: 'Cláusula 30ª' });
    const opposition = await recordOpposition(t.ctx, { relationshipId: hired.id, agreementId, clauseVersionId, receivedOn: day('2026-02-10'), channel: 'letter', note: 'Carta' });
    expect(opposition).toMatchObject({ receivedOn: '2026-02-10', channel: 'letter', withdrawnOn: null });
    const lines = (await recurringLines(t.ctx, { relationshipIds: [hired.id], from: day('2026-02-01'), to: day('2026-02-28') })).get(hired.id)!;
    expect(lines[0]).toMatchObject({ stopped: 'authorisation_inactive', segments: [{ from: '2026-02-01', to: '2026-02-09' }] });
    // No new deduction against a timely opposition; a withdrawal is a second row, and charges nothing back.
    await expect(recordAuthorisation(t.ctx, { relationshipId: hired.id, basis: 'collective_clause', agreementId, clauseVersionId, validFrom: day('2026-03-01') })).rejects.toMatchObject({ details: { rule: 'opposed' } });
    const withdrawn = await withdrawOpposition(t.ctx, { oppositionId: opposition.id, receivedOn: day('2026-04-01'), channel: 'letter' });
    expect(withdrawn.withdrawnOn).toBe('2026-04-01');
    await expect(withdrawOpposition(t.ctx, { oppositionId: opposition.id, receivedOn: day('2026-04-02'), channel: 'letter' })).rejects.toMatchObject({ details: { rule: 'already_withdrawn' } });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.opposition.recorded', 'pay.authorisation.opposed', 'pay.opposition.withdrawn']));
    await expectImmutable(t, payOpposition);
  });
});

/** An approved, narrative Clause Version of an agreement covering the Legal Entity. */
async function clause(t: TestContext, legalEntityId: Id): Promise<{ agreementId: Id; clauseVersionId: Id }> {
  let detail = await registerAgreement(t.ctx, {
    instrument: 'cct',
    title: 'CCT fictícia dos metalúrgicos',
    parties: [
      { role: 'worker_union' as const, name: 'Sindicato Fictício dos Metalúrgicos de Teste' },
      { role: 'employer_union' as const, name: 'Sindicato Fictício das Indústrias de Teste' },
    ],
    validFrom: day('2025-05-01'),
    validTo: day('2027-04-30'),
    scope: [{ legalEntityId }],
  });
  detail = await addClause(t.ctx, { agreementId: detail.id, number: 'Cláusula 30ª', title: 'Contribuição assistencial', text: 'Texto fictício de teste.' });
  detail = await approveClauseVersion(t.ctx, { versionId: detail.clauses[0]!.draft!.id });
  return { agreementId: detail.id, clauseVersionId: detail.clauses[0]!.versions[0]!.id };
}

describe('payroll\'s Input Source reads the new facts', () => {
  it('payrollInputs carries the recurring lines with their segments next to base pay', async () => {
    const { t, br } = await world();
    const premium = await element(t, 'function_premium');
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02', facts: { 'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'rate_of_base', rate: '0.40' } }] } } });
    const [schedule] = await paySchedules(t.ctx, { legalEntityId: br });
    const inputs = await payrollInputs(t.ctx, { legalEntityId: br, payScheduleId: schedule!.id, from: day('2026-11-01'), to: day('2026-11-30') });
    const mine = inputs.find(item => item.relationshipId === hired.id)!;
    expect(mine.segments).toHaveLength(1);
    expect(mine.recurring.map(line => line.elementCode)).toEqual(['function_premium']);
    expect(mine).toMatchObject({ destination: null, taxProfile: null, declarations: [] });
  });
});

describe('the screens', () => {
  it('lists lines for a specialist and gives the Person Record the parts the Grant reaches', async () => {
    const { t, br } = await world();
    const premium = await element(t, 'function_premium');
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02', facts: { 'pay.recurring': { elements: [{ elementId: premium, terms: { kind: 'fixed_amount', amount: '900' } }] } } });
    const listed = await recurringList(t.ctx, {});
    expect(listed.find(item => item.relationshipId === hired.id)).toMatchObject({ elementCode: 'function_premium', status: 'active', terms: { kind: 'fixed_amount', amount: '900' } });
    const records = await payRecordsOf(t.ctx, { personId: hired.personId });
    expect(records.recurring).toHaveLength(1);
    expect(records.payment.relationships.map(item => item.relationshipId)).toEqual([hired.id]);
  });
});

describe('the Processing Registry', () => {
  it('declares the recurring lines, authorisations and oppositions with their classes', () => {
    expect(recurringPrivacy.map(item => [item.activity, item.dataClasses])).toEqual([['pay.recurring', ['payroll_financial', 'payroll_restricted', 'directory']]]);
    expect(authorisationsPrivacy.map(item => item.activity)).toEqual(['pay.authorisations', 'pay.oppositions']);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/persons/[personId]/records',
  route: recordsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    realPeople(t);
    const { personId } = await hire(t, { legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', params: { personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ recurring: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/recurring',
  route: recurringRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/authorisations',
  route: authorisationsRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/oppositions',
  route: oppositionsRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toEqual([]),
});
