/**
 * The agreements part of the rules module through its entry point: register an agreement, approve a
 * Clause Version, propose, confirm in bulk and resolve; typed errors, audit events, version
 * conflicts and the database refusing a change to an approved version; narrative clauses, expired
 * agreements, a relationship's own decision, a retroactive version recording a Period Impact,
 * individual agreements backed by an Acceptance, re-confirmation after a Movement; the demo seed
 * and the access cases of the routes.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { movementApplied } from '../../../server/areas/people';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { acceptDocument, acceptanceToShow, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { demo as documentsDemo } from '../../../server/kernel/documents/demo';
import { createContext, defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { definePeriodOwner } from '../../../server/kernel/periods';
import {
  addAgreementScope, addClause, applicabilityOverview, applicabilityReadings, approveClauseVersion, confirmApplicability, draftClauseVersion,
  getAgreement, listAgreements, listIndividualAgreements, proposeApplicability, recordIndividualAgreement,
  registerAgreement, resolveRuleParameter,
  collectiveDismissalProtection, dismissalProtection,
} from '../../../server/kernel/rules';
import { hourBankWindow, overtimePremium } from '../../../server/areas/worktime';
import { demo } from '../../../server/kernel/rules/demo';
import { agreementClauseVersion } from '../../../server/kernel/rules/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import agreementRoute from '../../../server/api/huvela/ui/rules/agreements/[id].get';
import agreementsRoute from '../../../server/api/huvela/ui/rules/agreements.get';
import registerRoute from '../../../server/api/huvela/ui/rules/agreements.post';
import applicabilityRoute from '../../../server/api/huvela/ui/rules/applicability.get';
import confirmRoute from '../../../server/api/huvela/ui/rules/applicability/confirm.post';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testSubjectKind,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const SAO_PAULO_ZONE = TimeZone.parse('America/Sao_Paulo');
const ROOT = fictionalCnpjRoot('agreements-test:alpha');
const UNION_ROOT = fictionalCnpjRoot('agreements-test:union');

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('documents', documentDefaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

const PARTIES = [
  { role: 'worker_union' as const, name: 'Sindicato Fictício dos Trabalhadores de Teste', taxId: cnpjOf(UNION_ROOT, 1) },
  { role: 'employer_union' as const, name: 'Sindicato Fictício das Empresas de Teste' },
];

/** A Brazilian Legal Entity with two Establishments, a worker at each, and the test user holding a Grant over everyone. */
async function arrange(t: TestContext) {
  await grantFor(t, t, { capabilities: ['huvela.agreements.view', 'huvela.agreements.manage', 'huvela.agreements.confirm', 'huvela.documents.view', 'huvela.documents.manage'] });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Acordos Indústria Ltda.', currency: 'BRL', timeZone: SAO_PAULO_ZONE,
  });
  const office = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede', subdivision: 'SP',
  });
  const plant = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 2), headOffice: false, openedOn: day('2020-01-01'), name: 'Fábrica', subdivision: 'AM',
  });
  const rita = t.people.addRelationship({ name: 'Rita Lopes', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: office.id });
  const caio = t.people.addRelationship({ name: 'Caio Prado', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: office.id });
  const dora = t.people.addRelationship({ name: 'Dora Reis', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: plant.id });
  return { entity, office, plant, rita, caio, dora };
}

type World = Awaited<ReturnType<typeof arrange>>;

/** A CCT for 2026 over the office, with an overtime clause approved at 70%. */
async function agreementWithClause(t: TestContext, w: World, options: { value?: string | null; validTo?: LocalDate } = {}) {
  const registered = await registerAgreement(t.ctx, {
    instrument: 'cct',
    title: 'CCT Teste 2026',
    parties: PARTIES,
    validFrom: day('2026-01-01'),
    validTo: options.validTo ?? day('2026-12-31'),
    scope: [{ legalEntityId: w.entity.id, establishmentId: w.office.id }],
  });
  const withClause = await addClause(t.ctx, {
    agreementId: registered.id,
    number: 'Cláusula 7ª',
    title: 'Horas extras',
    parameterKey: overtimePremium.key,
    text: 'As horas extras serão pagas com adicional de 70% (texto fictício).',
    value: options.value === undefined ? '0.7' : options.value,
  }, { expectedVersion: registered.version });
  const clause = withClause.clauses[0]!;
  const approved = await approveClauseVersion(t.ctx, { versionId: clause.draft!.id }, { expectedVersion: withClause.version });
  return { agreement: approved, clause: approved.clauses[0]! };
}

async function proposeAndConfirm(t: TestContext, agreementId: Id) {
  const proposed = await proposeApplicability(t.ctx, { agreementId });
  return confirmApplicability(t.ctx, { decisions: proposed.proposed.map(decision => ({ decisionId: decision.id, outcome: decision.proposed })) });
}

describe('a Collective Agreement from registration to resolution', () => {
  it('distinguishes unconfirmed protection from no applicable finding and pins the approved dated clause', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    const updated = await addClause(t.ctx, {
      agreementId: agreement.id, number: '8', title: 'Estabilidade', text: 'Revisar antes de desligar.',
      parameterKey: dismissalProtection.key, value: true, effectFrom: ON,
    }, { expectedVersion: agreement.version });
    const versionId = updated.clauses.find(clause => clause.number === '8')!.draft!.id;
    await approveClauseVersion(t.ctx, { versionId }, { expectedVersion: updated.version });
    const read = (date: LocalDate, relationshipId = w.rita.relationshipId) => collectiveDismissalProtection(t.ctx, { relationshipId, date });
    expect(await read(ON)).toEqual({ clauses: [], unknown: true });
    await proposeAndConfirm(t, agreement.id);
    expect(await read(day('2026-11-13'))).toEqual({ clauses: [], unknown: false });
    expect(await read(ON)).toEqual({ clauses: [versionId], unknown: false });
    expect(await read(ON, w.dora.relationshipId)).toEqual({ clauses: [], unknown: false });
  });
  it('registers, approves a clause, proposes, confirms in bulk and resolves with its provenance', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const registered = await expectAuditEvent(t, { action: 'rules.collective_agreement.registered', subject: { kind: 'collective_agreement' } }, () => registerAgreement(t.ctx, {
      instrument: 'cct',
      title: 'CCT Teste 2026',
      registration: 'MR000001/2026',
      parties: PARTIES,
      validFrom: day('2026-01-01'),
      validTo: day('2026-12-31'),
      scope: [{ legalEntityId: w.entity.id, establishmentId: w.office.id }],
    }));
    expect(registered).toMatchObject({
      country: 'BR', instrument: 'cct', instrumentLabelKey: 'huvela.pack.br.agreements.instruments.cct', status: 'in_force', version: 1,
      scope: [{ legalEntityName: 'Alfa Acordos Indústria Ltda.', establishmentName: 'Sede', category: null }],
    });
    const withClause = await expectAuditEvent(t, { action: 'rules.agreement_clause.added' }, () => addClause(t.ctx, {
      agreementId: registered.id, number: 'Cláusula 7ª', title: 'Horas extras', parameterKey: overtimePremium.key, text: 'Adicional de 70%.', value: '0.70',
    }, { expectedVersion: 1 }));
    expect(withClause.clauses[0]).toMatchObject({ current: null, draft: { revision: 1, state: 'draft', value: '0.7' } });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.5');

    const approved = await expectAuditEvent(t, { action: 'rules.agreement_clause_version.approved' }, () =>
      approveClauseVersion(t.ctx, { versionId: withClause.clauses[0]!.draft!.id }, { expectedVersion: withClause.version }));
    expect(approved.clauses[0]).toMatchObject({ current: { revision: 1, state: 'approved' }, draft: null });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.5');

    const proposed = await expectAuditEvent(t, { action: 'rules.collective_agreement.applicability_proposed' }, () => proposeApplicability(t.ctx, { agreementId: registered.id }));
    expect(proposed.proposed).toEqual([expect.objectContaining({
      target: 'establishment', establishmentId: w.office.id, state: 'proposed', outcome: 'applies', from: '2026-01-01',
      reasons: ['huvela.pack.br.agreements.reasons.establishment_in_scope'], trigger: 'proposal',
    })]);
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.5');
    expect((await applicabilityOverview(t.ctx, { on: ON })).pending).toBe(1);

    const confirmed = await confirmApplicability(t.ctx, { decisions: [{ decisionId: proposed.proposed[0]!.id, outcome: 'applies' }] });
    expect(confirmed).toEqual([expect.objectContaining({ state: 'confirmed', outcome: 'applies' })]);
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('rules.applicability_decision.changed');

    const resolution = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON });
    expect(resolution).toMatchObject({ status: 'resolved', value: '0.7' });
    expect(resolution.winner).toMatchObject({
      source: 'collective_agreement',
      facts: { instrument: 'cct' },
      origin: { label: 'CCT Teste 2026', reference: 'Cláusula 7ª Horas extras', recordId: approved.clauses[0]!.id, versionId: approved.clauses[0]!.current!.id },
    });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.dora.relationshipId, date: ON })).value).toBe('0.5');
    const overview = await applicabilityOverview(t.ctx, { on: ON });
    expect(overview.pending).toBe(0);
    expect(overview.establishments.map(item => [item.name, item.agreements.map(agreement => agreement.decision?.outcome)])).toEqual([['Sede', ['applies']]]);
  });

  it('confirms an Establishment\'s proposals in bulk over HTTP, and refuses a decision replaced since it was read', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    await addAgreementScope(t.ctx, { agreementId: agreement.id, legalEntityId: w.entity.id, establishmentId: w.plant.id, category: 'Metalúrgicos' }, { expectedVersion: agreement.version });
    const proposed = await proposeApplicability(t.ctx, { agreementId: agreement.id });
    expect(proposed.proposed.map(decision => [decision.establishmentId, decision.outcome])).toEqual(expect.arrayContaining([[w.office.id, 'applies'], [w.plant.id, 'uncertain']]));
    const response = await t.request(confirmRoute, {
      method: 'POST',
      body: { decisions: proposed.proposed.map(decision => ({ decisionId: decision.id, outcome: decision.proposed })) },
    });
    expect(response).toMatchObject({ status: 200 });
    const stale = await t.request(confirmRoute, { method: 'POST', body: { decisions: [{ decisionId: proposed.proposed[0]!.id, outcome: 'does_not_apply', evidence: 'Revisto' }] } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    expect((await proposeApplicability(t.ctx, { agreementId: agreement.id })).skipped).toBe(2);
  });

  it('gives typed errors on registration, clauses, approval and confirmation', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const base = { instrument: 'cct', title: 'CCT', parties: PARTIES, validFrom: day('2026-01-01'), validTo: day('2026-12-31'), scope: [{ legalEntityId: w.entity.id }] };
    await expect(registerAgreement(t.ctx, { ...base, validTo: day('2028-01-01') })).rejects.toMatchObject({
      code: 'invalid_input', i18nKey: 'huvela.pack.br.agreements.errors.term_too_long', details: { issues: [{ path: ['validTo'] }] },
    });
    await expect(registerAgreement(t.ctx, { ...base, validTo: null })).rejects.toMatchObject({ i18nKey: 'huvela.pack.br.agreements.errors.term_required' });
    await expect(registerAgreement(t.ctx, { ...base, instrument: 'collective' })).rejects.toMatchObject({ details: { issues: [{ path: ['instrument'] }] } });
    await expect(registerAgreement(t.ctx, { ...base, parties: [PARTIES[1]!] })).rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.worker_union_required' });
    await expect(registerAgreement(t.ctx, { ...base, scope: [] })).rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.scope_required' });
    const lisbon = await createLegalEntity(t.ctx, { country: 'PT', taxId: '500000001', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon') });
    await expect(registerAgreement(t.ctx, { ...base, scope: [{ legalEntityId: w.entity.id }, { legalEntityId: lisbon.id }] })).rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.scope_country' });

    const { agreement } = await agreementWithClause(t, w);
    await expect(registerAgreement(t.ctx, { ...base, principalId: agreement.id, validFrom: day('2026-06-01'), validTo: day('2027-03-31') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.addendum_outside_principal' });
    await expect(addClause(t.ctx, { agreementId: agreement.id, number: '9ª', title: 'Banco', parameterKey: hourBankWindow.key, text: 'x', value: '6' }, { expectedVersion: agreement.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['value'] }] } });
    await expect(addClause(t.ctx, { agreementId: agreement.id, number: '9ª', title: 'Banco', parameterKey: hourBankWindow.key, text: 'x', value: 6, effectFrom: day('2025-12-01') }, { expectedVersion: agreement.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.effect_outside_term', details: { issues: [{ path: ['effectFrom'] }] } });
    await expect(addClause(t.ctx, { agreementId: agreement.id, number: '9ª', title: 'Banco', text: 'x' }, { expectedVersion: agreement.version - 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });

    const low = await addClause(t.ctx, { agreementId: agreement.id, number: '8ª', title: 'Horas extras noturnas', parameterKey: overtimePremium.key, text: 'Adicional de 40%.', value: '0.4' }, { expectedVersion: agreement.version });
    const draft = low.clauses.find(clause => clause.number === '8ª')!.draft!;
    await expect(approveClauseVersion(t.ctx, { versionId: draft.id }, { expectedVersion: low.version })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.agreements.errors.below_floor', params: { limit: '0.5' },
    });
    const proposed = await proposeApplicability(t.ctx, { agreementId: agreement.id });
    await expect(confirmApplicability(t.ctx, { decisions: [{ decisionId: proposed.proposed[0]!.id, outcome: 'does_not_apply' }] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.evidence_required', details: { issues: [{ path: ['decisions.0.evidence'] }] } });
    await expect(confirmApplicability(t.ctx, { decisions: [] })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('keeps an approved Clause Version immutable in the database, while a draft may still change', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement, clause } = await agreementWithClause(t, w);
    await expect(t.db.update(agreementClauseVersion).set({ text: 'Outro texto' }).where(eq(agreementClauseVersion.id, clause.current!.id))).rejects.toThrow();
    await expect(t.db.delete(agreementClauseVersion).where(eq(agreementClauseVersion.id, clause.current!.id))).rejects.toThrow();
    const drafted = await draftClauseVersion(t.ctx, { clauseId: clause.id, text: 'Adicional de 75%.', value: '0.75' }, { expectedVersion: agreement.version });
    const draft = drafted.clauses[0]!.draft!;
    expect(draft).toMatchObject({ revision: 2, value: '0.75' });
    await t.db.update(agreementClauseVersion).set({ note: 'ok' }).where(and(eq(agreementClauseVersion.id, draft.id), eq(agreementClauseVersion.state, 'draft')));
    const redrafted = await draftClauseVersion(t.ctx, { clauseId: clause.id, text: 'Adicional de 80%.', value: '0.8' }, { expectedVersion: drafted.version });
    expect(redrafted.clauses[0]!.draft).toMatchObject({ id: draft.id, revision: 2, value: '0.8' });
    await expect(approveClauseVersion(t.ctx, { versionId: clause.current!.id }, { expectedVersion: redrafted.version })).rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.already_approved' });
  });
});

describe('what an agreement offers the resolver', () => {
  it('forces review for a narrative clause', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w, { value: null });
    await proposeAndConfirm(t, agreement.id);
    expect(await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).toMatchObject({
      status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate',
    });
  });

  it('offers nothing after the term of an expired agreement', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w, { validTo: day('2026-06-30') });
    await proposeAndConfirm(t, agreement.id);
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-06-30') })).value).toBe('0.7');
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-07-01') })).winner?.source).toBe('statutory');
    expect((await getAgreement(t.ctx, { id: agreement.id, on: ON })).status).toBe('expired');
  });

  it('lets a relationship\'s own decision prevail over its Establishment\'s', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    await proposeAndConfirm(t, agreement.id);
    const own = await proposeApplicability(t.ctx, { agreementId: agreement.id, relationshipIds: [w.caio.relationshipId] });
    expect(own.proposed[0]).toMatchObject({ target: 'relationship', relationshipId: w.caio.relationshipId, establishmentId: w.office.id, outcome: 'applies' });
    await confirmApplicability(t.ctx, { decisions: [{ decisionId: own.proposed[0]!.id, outcome: 'does_not_apply', evidence: 'Motorista de categoria diferenciada (teste)' }] });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.caio.relationshipId, date: ON })).value).toBe('0.5');
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.7');
    const overview = await applicabilityOverview(t.ctx, { on: ON });
    expect(overview.establishments[0]!.relationships).toEqual([expect.objectContaining({ personName: 'Caio Prado', outcome: 'does_not_apply', evidence: 'Motorista de categoria diferenciada (teste)' })]);
  });

  it('as known at an instant, ignores a confirmation recorded later', async () => {
    const clock = manualClock(Instant.parse('2026-02-01T12:00:00.000Z'));
    const t = await createTestContext({ permissions: 'all', clock });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    clock.set(Instant.parse('2026-03-01T12:00:00.000Z'));
    await proposeAndConfirm(t, agreement.id);
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-02-15') })).value).toBe('0.7');
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-02-15'), asKnownAt: Instant.parse('2026-02-15T00:00:00.000Z') })).value).toBe('0.5');
  });

  it('records a Period Impact when a retroactive Clause Version reaches a locked period, without recalculating it', async () => {
    const clock = manualClock(Instant.parse('2026-03-20T12:00:00.000Z'));
    const t = await createTestContext({ permissions: 'all', clock });
    const w = await arrange(t);
    const { agreement, clause } = await agreementWithClause(t, w);
    await proposeAndConfirm(t, agreement.id);
    const payroll = definePeriodOwner({ owner: 'agreements-test', reopenPermission: 'huvela.agreements.manage' });
    const uses = await applicabilityReadings(t.ctx, { relationshipId: w.rita.relationshipId, date: day('2026-02-15') });
    await payroll.lock(t.ctx, { kind: 'competence', from: day('2026-02-01'), to: day('2026-03-01'), artifact: { kind: 'test_run', id: w.rita.relationshipId }, uses });
    expect(await payroll.impacts(t.ctx)).toEqual([]);

    const fresh = await getAgreement(t.ctx, { id: agreement.id });
    const drafted = await draftClauseVersion(t.ctx, { clauseId: clause.id, text: 'Adicional de 75% desde a data-base.', value: '0.75', effectFrom: day('2026-01-01') }, { expectedVersion: fresh.version });
    const approved = await approveClauseVersion(t.ctx, { versionId: drafted.clauses[0]!.draft!.id }, { expectedVersion: drafted.version });
    expect(approved.clauses[0]!.current).toMatchObject({ revision: 2, retroactive: true });
    const impacts = await payroll.impacts(t.ctx);
    expect(impacts).toEqual([expect.objectContaining({ timeline: 'rules.applicability_decision', write: 'correction', resolution: null })]);
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-02-15') })).value).toBe('0.75');
  });

  it('pins a resolution\'s readings and watches: confirming an agreement afterwards records an impact on the locked period', async () => {
    const clock = manualClock(Instant.parse('2026-03-20T12:00:00.000Z'));
    const t = await createTestContext({ permissions: 'all', clock });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    const proposed = await proposeApplicability(t.ctx, { agreementId: agreement.id });
    const before = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-02-15') });
    expect(before).toMatchObject({ status: 'resolved', value: '0.5' });
    expect(before.readings).toEqual(expect.arrayContaining([expect.objectContaining({ timeline: 'rules.applicability_decision', state: 'known', value: null })]));
    expect(before.watches).toEqual([
      { stream: 'rules.resolution', subjectId: w.entity.id },
      { stream: 'rules.resolution', subjectId: w.rita.relationshipId },
    ]);
    const closing = definePeriodOwner({ owner: 'agreements-stream-test', reopenPermission: 'huvela.agreements.manage' });
    await closing.lock(t.ctx, {
      kind: 'competence', from: day('2026-02-01'), to: day('2026-03-01'), artifact: { kind: 'test_run', id: w.rita.relationshipId },
      uses: before.readings, watches: before.watches,
    });

    await confirmApplicability(t.ctx, { decisions: proposed.proposed.map(decision => ({ decisionId: decision.id, outcome: decision.proposed })) });
    const impacts = await closing.impacts(t.ctx);
    expect(impacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ stream: 'rules.resolution', subjectId: w.entity.id, cause: expect.objectContaining({ kind: 'applicability_decision' }) }),
      expect.objectContaining({ timeline: 'rules.applicability_decision' }),
    ]));
  });
});

describe('individual agreements', () => {
  async function acceptedAgreement(t: TestContext, w: World, agreedValue: string) {
    await ensureDefaults(t.ctx);
    const ritaUser = await t.asUser({ id: 'rita' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, ritaUser, w.rita.personId);
    const document = await storeDocument(t.ctx, {
      type: 'other', relationshipId: w.rita.relationshipId, dataClass: 'employment', title: 'Acordo individual de banco de horas',
      file: { name: 'acordo.pdf', content: Buffer.from('%PDF-1.4\n% acordo\n%%EOF\n').toString('base64') },
    });
    const asked = await requestAcceptance(t.ctx, { documentId: document.id, personId: w.rita.personId, relationshipId: w.rita.relationshipId, level: 'simple_signature', agreedValue });
    const shown = await acceptanceToShow(ritaUser.ctx, { requestId: asked.id });
    const accepted = await acceptDocument(ritaUser.ctx, { requestId: asked.id, contentHash: shown.contentHash, confirmed: true });
    return accepted.acceptance!.id;
  }

  it('records the value carried by the Acceptance, which the resolver uses within the law', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const acceptanceId = await acceptedAgreement(t, w, '6');
    const recorded = await expectAuditEvent(t, { action: 'rules.individual_agreement.changed', subject: { kind: 'individual_agreement' } }, () =>
      recordIndividualAgreement(t.ctx, { relationshipId: w.rita.relationshipId, parameterKey: hourBankWindow.key, from: ON, acceptanceId, note: 'Acordo assinado' }));
    expect(recorded).toMatchObject({ value: 6, acceptanceId, personName: 'Rita Lopes', from: ON });
    const resolution = await resolveRuleParameter(t.ctx, { parameter: hourBankWindow, relationshipId: w.rita.relationshipId, date: ON });
    expect(resolution).toMatchObject({ status: 'resolved', value: 6, winner: { source: 'individual_agreement', origin: { recordId: acceptanceId } } });
    expect(await listIndividualAgreements(t.ctx, {})).toEqual([expect.objectContaining({ personName: 'Rita Lopes', value: 6 })]);
  });

  it('refuses a value above the individual maximum, another person\'s Acceptance and a date before it', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const acceptanceId = await acceptedAgreement(t, w, '12');
    await expect(recordIndividualAgreement(t.ctx, { relationshipId: w.rita.relationshipId, parameterKey: hourBankWindow.key, from: ON, acceptanceId }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.above_maximum', params: { limit: '6' } });
    await expect(recordIndividualAgreement(t.ctx, { relationshipId: w.caio.relationshipId, parameterKey: hourBankWindow.key, from: ON, acceptanceId }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.acceptance_of_another_person' });
    await expect(recordIndividualAgreement(t.ctx, { relationshipId: w.rita.relationshipId, parameterKey: hourBankWindow.key, from: day('2026-11-01'), acceptanceId }))
      .rejects.toMatchObject({ i18nKey: 'huvela.agreements.errors.before_acceptance' });
  });
});

describe('re-confirmation', () => {
  const announce = defineCommand('agreements-test.announce', async (ctx, input: { relationshipId: Id; personId: Id; legalEntityId: Id; effectiveDate: LocalDate }) => {
    await recordTestAuditEvent(ctx);
    const movementId = newId();
    await publish(ctx, movementApplied, {
      subject: { kind: testSubjectKind, id: movementId },
      data: { ...input, movementId, type: 'transfer', reasonClass: null, factGroups: ['work_setting'], correctsMovementId: null, batchId: null },
    });
  });

  it('proposes again when a relationship moves to another Establishment, never replacing the decision silently', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    await addAgreementScope(t.ctx, { agreementId: agreement.id, legalEntityId: w.entity.id, establishmentId: w.plant.id }, { expectedVersion: agreement.version });
    const own = await proposeApplicability(t.ctx, { agreementId: agreement.id, relationshipIds: [w.rita.relationshipId] });
    await confirmApplicability(t.ctx, { decisions: [{ decisionId: own.proposed[0]!.id, outcome: 'applies' }] });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.7');

    t.people.addRelationship({ relationshipId: w.rita.relationshipId, personId: w.rita.personId, legalEntityId: w.entity.id, start: day('2024-01-02'), establishmentId: w.plant.id });
    const event = { relationshipId: w.rita.relationshipId, personId: w.rita.personId, legalEntityId: w.entity.id, effectiveDate: day('2026-10-01') };
    await announce(t.ctx, event);
    await drainOutbox(t.ctx);
    const overview = await applicabilityOverview(t.ctx, { on: ON });
    const plant = overview.establishments.find(item => item.id === w.plant.id)!;
    expect(plant.relationships).toEqual([expect.objectContaining({ personName: 'Rita Lopes', state: 'proposed', trigger: 'context_change', from: '2026-10-01' })]);
    expect(plant.agreements[0]!.decision).toMatchObject({ state: 'proposed', trigger: 'context_change' });
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: ON })).value).toBe('0.5');
    expect((await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: w.rita.relationshipId, date: day('2026-09-30') })).value).toBe('0.7');
    await announce(t.ctx, event);
    await drainOutbox(t.ctx);
    expect((await applicabilityOverview(t.ctx, { on: ON })).pending).toBe(overview.pending);
  });
});

describe('demo', () => {
  it('seeds agreements, decisions confirmed and waiting, and an individual agreement backed by an Acceptance', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const ctx = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await ensureDefaults(ctx);
    await loadDemo(ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'documents', demo: documentsDemo }, { module: 'rules', demo: demo! }] });
    await grantFor(t, t, { capabilities: ['huvela.agreements.view'] });
    const viewer = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const { agreements } = await listAgreements(viewer, {});
    expect(agreements.map(agreement => agreement.status)).toEqual(expect.arrayContaining(['in_force', 'expired']));
    expect(agreements.some(agreement => agreement.predecessorId !== null)).toBe(true);
    const overview = await applicabilityOverview(viewer, {});
    const decisions = overview.establishments.flatMap(item => item.agreements.map(agreement => agreement.decision));
    expect(decisions.map(decision => [decision?.state, decision?.outcome])).toEqual(expect.arrayContaining([['confirmed', 'applies'], ['confirmed', 'uncertain'], ['confirmed', 'does_not_apply'], ['proposed', 'applies']]));
    expect(overview.establishments.flatMap(item => item.relationships).map(decision => decision.outcome)).toEqual(['does_not_apply']);
    expect(await listIndividualAgreements(viewer, {})).toEqual([expect.objectContaining({ value: 6, parameter: expect.objectContaining({ key: hourBankWindow.key }) })]);
  });
});

describe('routes', () => {
  it('registers and lists agreements over HTTP', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const w = await arrange(t);
    const created = await t.request(registerRoute, {
      method: 'POST',
      body: { instrument: 'act', title: 'ACT Teste', parties: [PARTIES[0]!, { role: 'employer', name: 'Alfa Acordos Indústria Ltda.' }], validFrom: '2026-01-01', validTo: '2026-12-31', scope: [{ legalEntityId: w.entity.id }] },
    });
    expect(created).toMatchObject({ status: 200, body: { instrument: 'act', status: 'in_force' } });
    const list = await t.request(agreementsRoute, { method: 'GET' });
    expect(list).toMatchObject({ status: 200, body: { agreements: [{ title: 'ACT Teste' }], legalEntities: [expect.objectContaining({ country: 'BR', instruments: expect.arrayContaining([expect.objectContaining({ code: 'act' })]) })] } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/agreements',
  route: agreementsRoute,
  arrange: async (t) => {
    const w = await arrange(t);
    await agreementWithClause(t, w);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ agreements: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/agreements/[id]',
  route: agreementRoute,
  arrange: async (t) => {
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    return { method: 'GET', params: { id: agreement.id } };
  },
});

/** A generic-pack agreement over the subject's Legal Entity, with the subject's own decision confirmed with evidence. */
async function subjectDecision(t: TestContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }) {
  const site = await createEstablishment(t.ctx, {
    legalEntityId: subject.legalEntityId, registrationNumber: `site-${subject.legalEntityId.slice(0, 8)}`, headOffice: true, openedOn: day('2020-01-01'), name: 'Sítio',
  });
  t.people.addRelationship({ relationshipId: subject.relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId, start: day('2024-01-02'), establishmentId: site.id });
  const agreement = await registerAgreement(t.ctx, {
    instrument: 'collective', title: 'Acordo colectivo', parties: [PARTIES[0]!], validFrom: day('2026-01-01'), validTo: null, scope: [{ legalEntityId: subject.legalEntityId }],
  });
  const own = await proposeApplicability(t.ctx, { agreementId: agreement.id, relationshipIds: [subject.relationshipId] });
  await confirmApplicability(t.ctx, { decisions: [{ decisionId: own.proposed[0]!.id, outcome: 'does_not_apply', evidence: 'Evidência protegida' }] });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/rules/applicability',
  route: applicabilityRoute,
  arrange: async (t) => {
    const w = await arrange(t);
    const { agreement } = await agreementWithClause(t, w);
    await proposeAndConfirm(t, agreement.id);
    return { method: 'GET', query: { on: '2026-11-14' } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ establishments: [] }),
  population: {
    capability: 'huvela.agreements.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      await subjectDecision(t, subject);
      return { request: { method: 'GET', query: { on: '2026-11-14' } } };
    },
  },
  dataClasses: {
    capability: 'huvela.agreements.view',
    classes: ['protected'],
    fields: ['evidence'],
    arrange: async (t, subject) => {
      await subjectDecision(t, subject);
      return { request: { method: 'GET', query: { on: '2026-11-14' } } };
    },
  },
});
