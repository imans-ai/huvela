/**
 * The rules module through its entry point: resolving the example Rule Parameters for an Employment
 * Relationship over the fake people port, Company Policies (success, typed errors, audit events, a
 * version conflict, "as known at"), the packs' registration, the demo seed and the access cases of
 * the routes.
 */
import { describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { countryPacks } from '../../../server/kernel/country';
import {
  type CandidateSource, type SourceOffer, getCompanyPolicy, listCompanyPolicies, registerCandidateSource,
  resolveRuleParameter, ruleParameters, setCompanyPolicy,
} from '../../../server/kernel/rules';
import { hourBankWindow, overtimePremium } from '../../../server/areas/worktime';
import { demo } from '../../../server/kernel/rules/demo';
import { companyPolicyVersion } from '../../../server/kernel/rules/schema';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import policyRoute from '../../../server/api/huvela/ui/rules/policies/[id].get';
import policiesRoute from '../../../server/api/huvela/ui/rules/policies.get';
import setPolicyRoute from '../../../server/api/huvela/ui/rules/policies.post';
import resolutionRoute from '../../../server/api/huvela/ui/rules/resolution.get';
import { type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const LISBON = TimeZone.parse('Europe/Lisbon');
const ROOT = fictionalCnpjRoot('rules-test:alpha');

/** A Brazilian and a Portuguese Legal Entity, each with one relationship in force. */
async function arrange(t: TestContext) {
  const brazil = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Regras Indústria Ltda.', currency: 'BRL', timeZone: SAO_PAULO,
  });
  const office = await createEstablishment(t.ctx, {
    legalEntityId: brazil.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede', subdivision: 'SP',
  });
  const lisbon = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: '500000000', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: LISBON,
  });
  const worker = t.people.addRelationship({ name: 'Rita Lopes', legalEntityId: brazil.id, start: day('2024-01-02'), establishmentId: office.id });
  const lisboeta = t.people.addRelationship({ name: 'Inês Faria', legalEntityId: lisbon.id, start: day('2024-01-02') });
  return { brazil, lisbon, worker: worker.relationshipId, lisboeta: lisboeta.relationshipId };
}

describe('resolving a Rule Parameter', () => {
  it('registers the overtime premium and the hour-bank window, declared by worktime and no longer examples', async () => {
    await createTestContext();
    expect(ruleParameters().map(parameter => [parameter.key, parameter.type, parameter.unit, parameter.example])).toEqual(expect.arrayContaining([
      ['worktime.hour_bank_window', 'integer', 'month', false],
      ['worktime.overtime_premium', 'rate', 'fraction', false],
    ]));
  });

  it('resolves the statutory value in Brazil with its provenance and pins', async () => {
    const t = await createTestContext();
    const { brazil, worker } = await arrange(t);
    const result = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON });
    expect(result).toMatchObject({
      status: 'resolved',
      value: '0.5',
      unit: 'fraction',
      legalEntityId: brazil.id,
      relationshipId: worker,
      pack: { code: 'br', release: expect.any(String) },
      asKnownAt: null,
    });
    expect(result.winner).toMatchObject({
      source: 'statutory',
      origin: { reference: expect.stringContaining('CF art. 7º, XVI'), pin: { pack: 'br', key: 'rules.examples', version: '2017.1', hash: expect.stringMatching(/^sha256:/) } },
    });
    expect(result.datasets).toEqual([result.winner!.origin.pin]);
    const window = await resolveRuleParameter(t.ctx, { parameter: 'worktime.hour_bank_window', relationshipId: worker, date: ON });
    expect(window).toMatchObject({ status: 'resolved', value: 0, unit: 'month' });
  });

  it('uses a Company Policy that improves the floor, and keeps the law as a candidate', async () => {
    const t = await createTestContext();
    const { brazil, worker } = await arrange(t);
    const policy = await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: day('2026-01-01'), value: '0.6', note: 'Política de horas extras 2026' });
    const result = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON });
    expect(result).toMatchObject({ status: 'resolved', value: '0.6' });
    expect(result.winner).toMatchObject({
      source: 'company_policy',
      origin: { recordId: policy.id, versionId: policy.history[0]!.id, reference: 'Política de horas extras 2026' },
    });
    expect(result.candidates.map(candidate => candidate.source)).toEqual(['statutory', 'company_policy']);
    expect(result.floorChecks).toEqual([expect.objectContaining({ bound: 'minimum', limit: '0.5', passed: true })]);
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: day('2025-12-31') })).value).toBe('0.5');
  });

  it('resolves the Lisbon entity from its Company Policy alone, and needs review without one', async () => {
    const t = await createTestContext();
    const { lisbon, lisboeta } = await arrange(t);
    expect(await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: lisboeta, date: ON })).toMatchObject({
      status: 'needs_review',
      reasonKey: 'huvela.rules.reasons.no_candidate',
      pack: { code: 'generic' },
    });
    await setCompanyPolicy(t.ctx, { legalEntityId: lisbon.id, parameterKey: overtimePremium.key, from: day('2026-01-01'), value: '0.25' });
    const result = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: lisboeta, date: ON });
    expect(result).toMatchObject({ status: 'resolved', value: '0.25', floorChecks: [], datasets: [], winner: { source: 'company_policy' } });
  });

  it('answers stale_dataset past the dataset coverage, naming the release', async () => {
    const t = await createTestContext();
    const { worker } = await arrange(t);
    expect(await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: day('2028-01-03') })).toMatchObject({
      status: 'stale_dataset',
      value: null,
      stale: { key: 'rules.examples', coverageUntil: '2027-12-31' },
    });
  });

  it('as known at an instant, ignores a Correction recorded later', async () => {
    const clock = manualClock(Instant.parse('2026-02-01T12:00:00.000Z'));
    const t = await createTestContext({ clock });
    const { brazil, worker } = await arrange(t);
    const first = await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: day('2026-01-01'), value: '0.6' });
    clock.set(Instant.parse('2026-03-01T12:00:00.000Z'));
    await setCompanyPolicy(t.ctx, {
      legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: day('2026-01-01'), value: '0.7', correction: true, reason: 'Typed 60% instead of 70%',
    }, { expectedVersion: first.version });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON })).value).toBe('0.7');
    const before = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON, asKnownAt: Instant.parse('2026-02-15T00:00:00.000Z') });
    expect(before).toMatchObject({ status: 'resolved', value: '0.6', asKnownAt: '2026-02-15T00:00:00.000Z' });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON, asKnownAt: Instant.parse('2026-01-15T00:00:00.000Z') })).value).toBe('0.5');
  });

  it('gathers candidates from every registered source, which the pack ranks', async () => {
    const t = await createTestContext();
    const { worker } = await arrange(t);
    const agreements: CandidateSource = {
      name: 'test.agreements',
      async gather(_ctx, request): Promise<SourceOffer> {
        if (request.relationshipId !== worker || request.context?.establishment === 'unknown') return { candidates: [], readings: [] };
        return { readings: [], candidates: [{
          id: 'agreement:act', source: 'collective_agreement', value: '0.75', validFrom: day('2026-01-01'), validTo: day('2027-12-31'),
          origin: { labelKey: 'test', label: 'ACT 2026', reference: 'Cláusula 7ª', pin: null, recordId: null, versionId: null, recordedAt: null },
          facts: { instrument: 'act' },
        }] };
      },
    };
    const undo = registerCandidateSource(agreements);
    try {
      const result = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON });
      expect(result).toMatchObject({ status: 'resolved', value: '0.75', winner: { id: 'agreement:act' } });
    }
    finally {
      undo();
    }
  });

  it('gives typed errors: unknown parameter, unknown relationship, relationship not in force', async () => {
    const t = await createTestContext();
    const { worker } = await arrange(t);
    await expect(resolveRuleParameter(t.ctx, { parameter: 'time.nothing', relationshipId: worker, date: ON }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.unknown_parameter' });
    await expect(resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: t.people.addPerson({ name: 'Nobody' }), date: ON }))
      .rejects.toMatchObject({ code: 'not_found' });
    await expect(resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: day('2023-01-01') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated' });
  });
});

describe('Company Policies', () => {
  it('creates a policy on its first version and records who did it', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    const policy = await expectAuditEvent(t, {
      action: 'rules.company_policy.created',
      subject: { kind: 'company_policy' },
    }, () => setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: day('2026-01-01'), value: '0.60' }));
    expect(policy).toMatchObject({
      legalEntityId: brazil.id,
      country: 'BR',
      pack: 'br',
      version: 1,
      parameter: { key: 'worktime.overtime_premium', example: false },
      current: { value: '0.6', from: '2026-01-01', to: null },
      outcome: { status: 'resolved', value: '0.6', relationshipId: null },
    });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('rules.company_policy.changed');
    await expectAuditEvent(t, {
      action: 'rules.company_policy.changed',
      subject: { kind: 'company_policy', id: policy.id },
    }, () => setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: day('2027-01-01'), value: '0.65' }, { expectedVersion: 1 }));
    const detail = await getCompanyPolicy(t.ctx, { id: policy.id, on: day('2027-02-01') });
    expect(detail).toMatchObject({ version: 2, current: { value: '0.65', from: '2027-01-01' } });
    expect(detail.history.map(row => [row.from, row.to, row.value])).toEqual([['2027-01-01', null, '0.65'], ['2026-01-01', '2027-01-01', '0.6']]);
    const list = await listCompanyPolicies(t.ctx, { on: ON });
    expect(list.policies.map(row => [row.legalEntityName, row.parameter.key, row.current?.value])).toEqual([['Alfa Regras Indústria Ltda.', 'worktime.overtime_premium', '0.6']]);
    expect(list.parameters.map(parameter => parameter.key)).toEqual(expect.arrayContaining(['worktime.overtime_premium', 'worktime.hour_bank_window']));
  });

  it('refuses a value below the legal floor, or above the legal maximum, naming the limit', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    await expect(setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: ON, value: '0.4' })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.rules.errors.below_floor',
      params: { limit: '0.5' },
      details: { issues: [{ path: ['value'] }] },
    });
    await expect(setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: hourBankWindow.key, from: ON, value: 6 })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.rules.errors.above_maximum',
      params: { limit: '1' },
    });
    expect((await listCompanyPolicies(t.ctx, {})).policies).toEqual([]);
  });

  it('refuses a value of the wrong type, an unknown parameter or Legal Entity, a correction without reason and a withdrawal of nothing', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    const base = { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: ON };
    await expect(setCompanyPolicy(t.ctx, { ...base, value: 60 })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['value'] }] } });
    await expect(setCompanyPolicy(t.ctx, { ...base, parameterKey: 'time.nothing', value: '0.6' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.unknown_parameter' });
    await expect(setCompanyPolicy(t.ctx, { ...base, legalEntityId: t.people.addPerson({ name: 'x' }), value: '0.6' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: '0.6', correction: true })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.reason_required' });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: null })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.rules.errors.nothing_to_withdraw' });
    await expect(setCompanyPolicy(t.ctx, { ...base, from: day('2028-02-01'), value: '0.6' })).rejects.toMatchObject({ code: 'stale_dataset' });
  });

  it('refuses a version based on a stale version of the policy', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    const base = { legalEntityId: brazil.id, parameterKey: overtimePremium.key };
    await setCompanyPolicy(t.ctx, { ...base, from: day('2026-01-01'), value: '0.6' }, { expectedVersion: 0 });
    await setCompanyPolicy(t.ctx, { ...base, from: day('2026-06-01'), value: '0.65' }, { expectedVersion: 1 });
    await expect(setCompanyPolicy(t.ctx, { ...base, from: day('2026-09-01'), value: '0.7' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('withdraws a policy from a date, after which the law applies again', async () => {
    const t = await createTestContext();
    const { brazil, worker } = await arrange(t);
    const base = { legalEntityId: brazil.id, parameterKey: overtimePremium.key };
    await setCompanyPolicy(t.ctx, { ...base, from: day('2026-01-01'), value: '0.6' });
    const withdrawn = await setCompanyPolicy(t.ctx, { ...base, from: day('2026-10-01'), value: null, reason: 'Policy ended' });
    expect(withdrawn.current).toBeNull();
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON })).winner?.source).toBe('statutory');
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: day('2026-09-30') })).value).toBe('0.6');
  });

  it('keeps the version Timeline under the kernel guard: a direct delete is refused by the database', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: ON, value: '0.6' });
    await expect(t.db.delete(companyPolicyVersion)).rejects.toThrow();
  });
});

describe('packs and demo', () => {
  it('shows the br dataset on the Country packs page', async () => {
    const t = await createTestContext();
    const view = await countryPacks(t.ctx, { on: ON });
    const brazil = view.packs.find(pack => pack.code === 'br')!;
    expect(brazil.datasets.find(item => item.key === 'rules.examples')).toMatchObject({ status: 'current', currentVersion: '2017.1', coverageUntil: '2027-12-31' });
  });

  it('seeds a policy improving the floor at the main Brazilian entity and one for Lisbon', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: null }, { module: 'rules', demo: demo! }] });
    const { policies } = await listCompanyPolicies(t.ctx, {});
    expect(policies.map(row => [row.country, row.parameter.key, row.current?.value])).toEqual(expect.arrayContaining([
      ['BR', 'worktime.overtime_premium', '0.6'],
      ['PT', 'worktime.overtime_premium', '0.25'],
    ]));
    const lisbon = policies.find(row => row.country === 'PT')!;
    expect((await getCompanyPolicy(t.ctx, { id: lisbon.id })).outcome).toMatchObject({ status: 'resolved', value: '0.25', pack: { code: 'generic' } });
  });
});

describe('routes', () => {
  it('sets and reads a policy over HTTP, with If-Match', async () => {
    const t = await createTestContext({ permissions: ['huvela.policies.view', 'huvela.policies.manage'] });
    const { brazil, worker } = await arrange(t);
    const created = await t.request(setPolicyRoute, {
      method: 'POST',
      body: { legalEntityId: brazil.id, parameterKey: 'worktime.overtime_premium', from: '2026-01-01', value: '0.6' },
      headers: { 'if-match': '"0"' },
    });
    expect(created).toMatchObject({ status: 200, body: { version: 1, current: { value: '0.6' } } });
    const stale = await t.request(setPolicyRoute, {
      method: 'POST',
      body: { legalEntityId: brazil.id, parameterKey: 'worktime.overtime_premium', from: '2026-06-01', value: '0.7' },
      headers: { 'if-match': '"0"' },
    });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const resolution = await t.request(resolutionRoute, { method: 'GET', query: { parameter: 'worktime.overtime_premium', relationshipId: worker, date: '2026-11-14' } });
    expect(resolution).toMatchObject({ status: 200, body: { status: 'resolved', value: '0.6' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/policies/[id]',
  route: policyRoute,
  arrange: async (t) => {
    const { brazil } = await arrange(t);
    const policy = await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: ON, value: '0.6' });
    return { method: 'GET', params: { id: policy.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/policies',
  route: policiesRoute,
  arrange: async (t) => {
    const { brazil } = await arrange(t);
    await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: overtimePremium.key, from: ON, value: '0.6' });
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ policies: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/resolution (a relationship outside the actor\'s Organization)',
  route: resolutionRoute,
  arrange: async (t) => {
    const { worker } = await arrange(t);
    return { method: 'GET', query: { parameter: 'worktime.overtime_premium', relationshipId: worker, date: '2026-11-14' } };
  },
});
