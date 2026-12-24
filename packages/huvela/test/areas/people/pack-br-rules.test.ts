/**
 * The Brazil pack's people rules through the `people` area's entry points, with the `br` pack
 * registered by the composition root as in production: a contract change stays pending until the
 * person accepts its amendment (CLT art. 468), with the rules it was reviewed with pinned on it; a
 * pregnancy certificate is refused at upload (Lei 9.029/1995); a criminal-record certificate needs
 * a justification tied to the Job; a rehire on a fixed term within six months of another warns and
 * keeps the warning on its hire Movement (CLT art. 452); the capability map shows the review as
 * partial with its notes; and the demo shows the three cases of the review.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chainOf, completeness, confirmRelationship, createPerson, draftRelationship, draftSuccessor, movementDetail, peoplePortAdapter, proposeMovement,
  requestTermination, saveDocumentRequirement, submitMovement,
} from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { peopleManagementAppointment } from '../../../server/areas/people/management/schema';
import { peopleMovement } from '../../../server/areas/people/relationships/core/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { addCatalogItem } from '../../../server/kernel/catalog';
import { countryCapabilities } from '../../../server/kernel/country';
import { acceptDocument, acceptanceToShow, acceptancesFor, createTemplate, documentType, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { acceptanceRequest } from '../../../server/kernel/documents/schema';
import { createContext } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { type PeoplePort, providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, accessAdministrator, createTestContext, grantFor, linkFor, seen } from '../../support';
import { placementFacts, placementStructure } from './placement';

// Test the pack's rehire advice independently of the Journeys workflow.
vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const HR = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.people.configure', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view',
  'huvela.documents.manage',
];
const pdf = (text: string) => ({ name: `${text}.pdf`, bytes: new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`) });
const RULES = 'huvela.pack.br.people.rules';
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly entity: Id;
  readonly approver: TestContext;
  readonly worker: Hired;
}

/** Hires a Person with a fictional CPF into the Brazilian Legal Entity, placed in the test structure. */
async function hire(t: TestContext, entity: Id, input: { start?: string; contractTerms?: Record<string, unknown> } = {}): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, {
    civilIdentity: { legalName: `Luíza Prado ${names}`, givenNames: 'Luíza', familyNames: `Prado ${names}`, birthDate: day('1991-04-12') },
    identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`pack-br-rules-test:${names}`) }],
  })).id;
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: entity, kind: 'employee', start: day(input.start ?? '2024-01-02'), contractTerms: input.contractTerms ?? { contractType: 'indefinite', weeklyHours: 44 }, facts: await placementFacts(t, entity),
  });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

/** HR (the test user), a Brazilian Legal Entity, an HR approver with an HR generalist Grant, and one worker. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const entity = (await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`pack-br-rules-test:company:${names}`), 1),
    legalName: 'Empresa Teste Regras Brasil Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  })).id;
  await placementStructure(t);
  const worker = await hire(t, entity);
  const hrPerson = await hire(t, entity);
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view', 'huvela.documents.manage'] });
  await linkFor(t, approver, hrPerson.personId);
  const admin = await accessAdministrator(t);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  await grantFor(t, approver, { capabilities: ['huvela.documents.manage'] });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, entity, approver, worker };
}

async function approve(w: World, caseId: Id | null): Promise<void> {
  const state = await caseState(w.t.ctx, { caseId: caseId! });
  await decideCase(w.approver.ctx, { caseId: caseId!, outcome: 'approved' }, { expectedVersion: state!.version });
}

const movementRow = async (t: TestContext, id: Id) => (await t.db.select().from(peopleMovement).where(eq(peopleMovement.id, id)))[0]!;

describe('a contract change in Brazil', () => {
  it('asks for the Acceptance of the amendment (CLT art. 468), pins the rules, and stays pending until the person accepts', async () => {
    const w = await world();
    await createTemplate(w.t.ctx, { code: 'aditivo', name: 'Aditivo contratual', type: 'contract_amendment', dataClass: 'employment', title: 'Aditivo', body: '<p>Aditivo ao contrato de trabalho.</p>' });
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.worker.id, type: 'contract_change', effectiveDate: day('2026-12-01'), reasonCode: 'adjustment', changes: { contract_terms: { contractType: 'indefinite', weeklyHours: 40 } } });
    expect(proposed.findings.filter(finding => finding.severity === 'error')).toEqual([]);
    expect(proposed.review).toMatchObject({
      statutory: 'partial',
      acceptances: [{ code: 'contract_amendment', labelKey: `${RULES}.acceptances.amendment`, blocking: true }],
      deadlines: [{ code: 'br.esocial.s2206', due: '2027-01-15' }],
    });
    const { pins } = await movementRow(w.t, proposed.id);
    expect(pins.map(pin => pin.key)).toEqual(expect.arrayContaining(['people.worker-categories', 'people.movement-rules']));
    expect(pins.find(pin => pin.key === 'people.movement-rules')).toMatchObject({ version: '2026.1' });

    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    await approve(w, pending.approvalCaseId);
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page).toMatchObject({ state: 'pending', acceptances: [expect.objectContaining({ state: 'pending' })] });

    const [request] = await w.t.db.select().from(acceptanceRequest).where(and(eq(acceptanceRequest.organizationId, w.t.organization.id), eq(acceptanceRequest.subjectId, proposed.id)));
    const self = await w.t.asUser({ id: 'luiza', name: 'Luíza' }, { permissions: ['huvela.self.use', 'huvela.documents.view'] });
    await linkFor(w.t, self, w.worker.personId);
    const shown = await acceptanceToShow(self.ctx, { requestId: request!.id });
    await acceptDocument(self.ctx, { requestId: request!.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: shown.request.version });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });
});

describe('documents in Brazil', () => {
  it('refuses a pregnancy certificate at upload (Lei 9.029/1995 art. 2, I)', async () => {
    const w = await world();
    await addCatalogItem(w.t.ctx, { kind: documentType.key, code: 'pregnancy_certificate', labels: { 'pt-BR': 'Atestado de gravidez', 'en': 'Pregnancy certificate' }, activeFrom: day('2020-01-01') });
    await expect(storeDocument(w.t.ctx, { type: 'pregnancy_certificate', relationshipId: w.worker.id, dataClass: 'personal_identity', file: pdf('atestado') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'type_forbidden' } });
  });

  it('refuses a criminal-record certificate without a justification tied to the Job, and takes it with one', async () => {
    const w = await world();
    await addCatalogItem(w.t.ctx, { kind: documentType.key, code: 'criminal_record_certificate', labels: { 'pt-BR': 'Certidão de antecedentes criminais', 'en': 'Criminal-record certificate' }, activeFrom: day('2020-01-01') });
    const upload = () => storeDocument(w.t.ctx, { type: 'criminal_record_certificate', relationshipId: w.worker.id, dataClass: 'personal_identity', file: pdf('certidao') });
    await expect(upload()).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'justification_required' } });
    const { jobId } = await placementStructure(w.t);
    await saveDocumentRequirement(w.t.ctx, {
      source: 'organization', type: 'criminal_record_certificate', predicates: [{ kind: 'job', values: [jobId] }], trigger: { kind: 'at_confirmation' }, severity: 'warn', dueDays: 10, justification: 'Vigilância armada (Lei 7.102/1983)',
    }, { expectedVersion: 0 });
    expect((await upload()).type).toBe('criminal_record_certificate');
  });

  it('serves the Brazilian requirements, so completeness no longer reports records only', async () => {
    const w = await world();
    const found = (await completeness(w.t.ctx, { relationshipIds: [w.worker.id], purpose: 'confirmation', date: TODAY })).get(w.worker.id)!;
    expect(found.some(item => item.requirement.key === 'capability:people.requirements')).toBe(false);
  });
});

describe('a rehire on a fixed term (CLT art. 452)', () => {
  it('warns within six months of the previous fixed term and keeps the warning and the rules on its hire Movement', async () => {
    const w = await world();
    const first = await hire(w.t, w.entity, { start: '2025-06-01', contractTerms: { contractType: 'fixed_term', plannedEnd: day('2026-05-31'), weeklyHours: 44 } });
    const chapter = (await chainOf(w.t.ctx, { personId: first.personId })).chapters.find(item => item.relationshipId === first.id)!;
    const ending = await requestTermination(w.t.ctx, { relationshipId: first.id, lastDay: day('2026-05-31'), reasonCode: 'end_of_term' }, { expectedVersion: chapter.version });
    await approve(w, ending.approvalCaseId);
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });

    const drafted = await draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: first.id,
      successionKind: 'rehire',
      legalEntityId: w.entity,
      kind: 'employee',
      start: day('2026-09-01'),
      contractTerms: { contractType: 'fixed_term', plannedEnd: day('2027-02-28'), weeklyHours: 44 },
      facts: await placementFacts(w.t, w.entity),
    });
    expect(drafted.chain.verdict).toMatchObject({ verdict: 'warn', findings: [expect.objectContaining({ code: 'br.fixed_term_succession', labelKey: `${RULES}.findings.fixed_term_succession` })] });
    const stored = await movementRow(w.t, drafted.movementId);
    expect(stored.review?.warnings.map(item => item.code)).toContain('br.fixed_term_succession');
    expect(stored.pins.map(pin => pin.key)).toContain('people.movement-rules');
  });
});

describe('the capability map', () => {
  it('shows the review and the requirements as partial for Brazil, with a note for each rule that waits for a later area', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const view = await countryCapabilities(t.ctx, { country: 'BR', on: TODAY });
    const relationship = view.capabilities.find(item => item.port === 'people.relationship');
    expect(relationship).toMatchObject({ level: 'partial' });
    expect(relationship!.notes).toEqual(expect.arrayContaining([`${RULES}.notes.pay_rules_wait`, `${RULES}.notes.filings_wait`, `${RULES}.notes.number_presumed`, `${RULES}.notes.quarantine_settings_wait`]));
    expect(view.capabilities.find(item => item.port === 'people.requirements')).toMatchObject({ level: 'partial', notes: [`${RULES}.notes.requirements`] });
  });
});

describe('the demo', () => {
  it('reviews the transfer to Manaus with the given consent, keeps a contract change waiting for its Acceptance, and warns about the acting appointment', async () => {
    registerProcessingDeclarations(privacyDeclarations);
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('people') });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${JSON.stringify(loaded)}`);
    const s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    const accepted = async (movementId: Id) => (await acceptancesFor(ctx, { subject: { kind: 'movement', id: movementId } })).map(item => item.state);

    const transfer = s.movements.find(item => item.key === s.cases.futureTransferToManaus)!;
    const moved = await movementRow(t, transfer.id);
    expect(moved.state).toBe('applied');
    expect(moved.review?.acceptances).toEqual([expect.objectContaining({ labelKey: `${RULES}.acceptances.transfer_consent` })]);
    expect(await accepted(transfer.id)).toEqual(['accepted']);

    const changeId = s.id('people-pack-br:pending-contract-change');
    const change = await movementRow(t, changeId);
    expect(change).toMatchObject({ state: 'pending', type: 'contract_change' });
    expect(change.review?.acceptances).toEqual([expect.objectContaining({ blocking: true })]);
    expect(await accepted(changeId)).toEqual(['pending']);

    const acting = s.actingAppointments.find(item => item.key === s.cases.actingManager)!;
    const [appointment] = await t.db.select().from(peopleManagementAppointment).where(eq(peopleManagementAppointment.id, acting.id));
    expect(appointment!.review?.warnings.map(item => item.code)).toEqual(['br.substitution_pay']);
  }, 300_000);
});
