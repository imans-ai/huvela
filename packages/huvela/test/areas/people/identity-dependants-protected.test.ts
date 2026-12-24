/**
 * Operation groups `identity/dependants` and `identity/protected` of the `people` area through the
 * area's entry point: an employee proposes a Dependant and a Designation and a holder of the class
 * applies them; a purpose the test registers validates its fields and evidence; an exclusive
 * purpose claimed by two parents for the same child; Statutory Declarations and Quota Eligibility
 * recorded and audited; typed errors and a version conflict; the Voluntary Self-identification kept
 * to its subject; the Processing Registry; the demo parts; and the access cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addDesignationEvidence, confirmRelationship, createPerson, dependantsOf, designate, draftRelationship, myDependants, mySelfIdentification, personRecord,
  proposeDependant, proposeDesignation, protectedRecordOf, recordQuotaEligibility, recordSelfIdentification, recordStatutoryDeclaration, saveDependant,
  under18On, withdrawSelfIdentification,
} from '../../../server/areas/people';
import { type DesignationPurpose, defineDesignationPurpose, registerDesignationPurpose, registerQuotaAssessmentSource } from '../../../server/areas/people/ports';
import { demo as dependantsDemo } from '../../../server/areas/people/identity/dependants/demo';
import { privacy as dependantsPrivacy } from '../../../server/areas/people/identity/dependants/privacy';
import { peopleDependant, peopleDependantDesignation } from '../../../server/areas/people/identity/dependants/schema';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as protectedDemo } from '../../../server/areas/people/identity/protected/demo';
import { selfIdentificationKind } from '../../../server/areas/people/identity/protected/kinds';
import { privacy as protectedPrivacy } from '../../../server/areas/people/identity/protected/privacy';
import { peopleQuotaEligibility, peopleSelfIdentification } from '../../../server/areas/people/identity/protected/schema';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { authorize, grantAccess, listProfiles, readWithAccess } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { accessLog } from '../../../server/kernel/audit/schema';
import { myDocuments, readLink, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { exportFor, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import dependantsRoute from '../../../server/api/huvela/ui/people/persons/[personId]/dependants.get';
import protectedRoute from '../../../server/api/huvela/ui/people/persons/[personId]/protected.get';
import mySelfRoute from '../../../server/api/huvela/ui/people/me/self-identification.get';
import { placementFacts } from './placement';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

// This People fixture supplies its own implementation of the assessment port.
vi.mock('../../../server/composition/occupational-health/quota', () => ({ register: () => {} }));

const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const START = LocalDate.parse('2024-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const pdf = (text: string) => ({ name: 'declaracao.pdf', content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('access', accessDefaults), registerDefaults('documents', documentsDefaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));
const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()!();
});

/** A purpose of the test's own, as an owning area would register it: a school statement every six months. */
function testPurpose(key: string, overrides: Partial<DesignationPurpose> = {}): string {
  const purpose = defineDesignationPurpose({
    key,
    labelKey: 'huvela.people.identity_dependants.purposes.demo_school_support',
    owner: 'test',
    fields: [{ code: 'school_year', labelKey: 'huvela.people.identity_dependants.purposes.fields.school_year', type: 'text', required: true }],
    evidence: { required: true, dueDays: 30, periodicityMonths: 6, documentTypes: ['education_certificate'] },
    retentionMonths: 24,
    relations: ['child'],
    ...overrides,
  });
  undo.push(registerDesignationPurpose(purpose));
  return purpose.key;
}

async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant across Legal Entities', reason: 'Test' });
}

interface Someone {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly user: TestContext;
}

async function someone(t: TestContext, legalEntityId: Id, input: { id: string; legalName: string; managerId?: Id; permissions: readonly `${string}.${string}.${string}`[] }): Promise<Someone> {
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: input.legalName, birthDate: LocalDate.parse('1988-05-02') } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: START, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
  t.people.addPerson({ personId: person.id, name: input.legalName });
  t.people.addRelationship({ relationshipId: drafted.relationship.id, personId: person.id, legalEntityId, start: START, managerId: input.managerId ?? null });
  const user = await t.asUser({ id: input.id, name: input.id }, { permissions: input.permissions });
  await linkFor(t, user, person.id);
  return { personId: person.id, relationshipId: drafted.relationship.id, user };
}

const HR_PERMISSIONS = ['huvela.self.use', 'huvela.people.view', 'huvela.people.manage', 'huvela.approvals.decide', 'huvela.documents.manage', 'huvela.documents.view'] as const;
/** The health professional's: they read the health evidence behind a Quota Eligibility. */
const SPECIALIST_PERMISSIONS = [
  'huvela.self.use', 'huvela.people.view', 'huvela.protected.read', 'huvela.protected.manage', 'huvela.documents.manage', 'huvela.documents.view', 'huvela.health_occupational.read',
] as const;

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  /** An employee; her line manager is `boss`. */
  readonly ana: Someone;
  /** Ana's line manager, who holds `huvela.people.view` and `huvela.protected.read` but no Grant. */
  readonly boss: Someone;
  /** Another employee, the child's other parent. */
  readonly bruno: Someone;
  /** An HR generalist covering the Legal Entity (no `protected`). */
  readonly hr: Someone;
  /** A specialist with a Grant carrying `protected` over the Legal Entity. */
  readonly specialist: Someone;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [...PEOPLE, 'huvela.documents.manage', 'huvela.documents.view'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const boss = await someone(t, legalEntityId!, { id: 'boss', legalName: 'Marta Chefe Lima', permissions: ['huvela.self.use', 'huvela.team.use', 'huvela.people.view', 'huvela.protected.read'] });
  const ana = await someone(t, legalEntityId!, { id: 'ana', legalName: 'Ana Ribeiro Costa', managerId: boss.relationshipId, permissions: ['huvela.self.use'] });
  const bruno = await someone(t, legalEntityId!, { id: 'bruno', legalName: 'Bruno Maia Fonseca', permissions: ['huvela.self.use'] });
  const hr = await someone(t, legalEntityId!, { id: 'hr', legalName: 'Helena Prado Souza', permissions: [...HR_PERMISSIONS] });
  await grantProfile(t, hr.user, 'hr_generalist', [legalEntityId!]);
  await grantFor(t, hr.user, { capabilities: ['huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['personal_identity'], legalEntityIds: [legalEntityId!] });
  const specialist = await someone(t, legalEntityId!, { id: 'specialist', legalName: 'Sara Teles Vidal', permissions: [...SPECIALIST_PERMISSIONS] });
  await grantFor(t, specialist.user, {
    capabilities: ['huvela.people.view', 'huvela.protected.read', 'huvela.protected.manage', 'huvela.documents.manage', 'huvela.documents.view'],
    dataClasses: ['directory', 'employment', 'personal_identity', 'protected', 'health_occupational'],
    legalEntityIds: [legalEntityId!],
  });
  return { t, legalEntityId: legalEntityId!, ana, boss, bruno, hr, specialist };
}

/** Decides the open case of a proposal as `decider`. */
async function decide(w: World, decider: TestContext, caseId: Id | null, outcome: 'approved' | 'rejected'): Promise<void> {
  const status = await caseState(w.t.ctx, { caseId: caseId! });
  await decideCase(decider.ctx, { caseId: caseId!, outcome, ...(outcome === 'rejected' ? { comment: 'Falta a certidão' } : {}) }, { expectedVersion: status!.version });
}

const child = { name: 'Davi Ribeiro Costa', birthDate: LocalDate.parse('2016-02-10'), relation: 'child' };

/**
 * The access kernel's rule for a self-only record, asked about any Person: the read and the write
 * check the group makes about the viewer's own Voluntary Self-identification.
 */
const selfIdentificationAbout = defineQuery('test.selfIdentificationAbout', async (ctx, input: { personId: Id }) => readWithAccess<{ id: Id; value: string | null }>(ctx, {
  capability: 'huvela.self.use',
  subjectKind: selfIdentificationKind,
  subject: { person: peopleSelfIdentification.personId },
  tables: peopleSelfIdentification,
  selfOnly: true,
  describe: { personId: input.personId },
  query: ({ where, select }) => ctx.tx.select({ id: peopleSelfIdentification.id, value: peopleSelfIdentification.value, ...select })
    .from(peopleSelfIdentification)
    .where(and(eq(peopleSelfIdentification.organizationId, ctx.organization.id), eq(peopleSelfIdentification.personId, input.personId), where)) as unknown as Promise<{ id: Id; value: string | null }[]>,
}));

const mayWriteSelfIdentification = defineQuery('test.mayWriteSelfIdentification', async (ctx, input: { personId: Id }) => authorize(ctx, {
  capability: 'huvela.self.use',
  subject: { personId: input.personId },
  classes: ['protected'],
  selfOnly: true,
}));

describe('an employee\'s proposal', () => {
  it('of a Dependant and a Designation is applied by a holder of the class, never by her line manager', async () => {
    const w = await world();
    const { t, ana, boss, hr } = w;
    const purpose = testPurpose('test.school_allowance');
    const proposed = await expectAuditEvent(ana.user, { action: 'people.dependant.proposed', subject: { kind: 'people_dependant', personId: ana.personId } },
      () => proposeDependant(ana.user.ctx, child));
    expect(proposed).toMatchObject({ state: 'proposed', proposedBySelf: true, minor: true, name: 'Davi Ribeiro Costa' });
    expect(proposed.approvalCaseId).not.toBeNull();
    const designation = await proposeDesignation(ana.user.ctx, {
      dependantId: proposed.id, purpose, scope: 'relationship', relationshipId: ana.relationshipId, validFrom: TODAY, data: { school_year: '5º ano' },
    });
    expect(designation).toMatchObject({ warnings: [], designation: { state: 'proposed', purpose, legalEntityId: w.legalEntityId } });

    await expect(decide(w, boss.user, proposed.approvalCaseId, 'approved')).rejects.toMatchObject({ code: 'no_access' });
    await expect(decide(w, ana.user, proposed.approvalCaseId, 'approved')).rejects.toMatchObject({ code: 'no_access' });
    await decide(w, hr.user, proposed.approvalCaseId, 'approved');
    await decide(w, hr.user, designation.designation.approvalCaseId, 'approved');

    const mine = await myDependants(ana.user.ctx, {});
    expect(mine.items).toMatchObject([{ id: proposed.id, state: 'active', designations: [{ state: 'active', evidenceStatus: 'due_soon', evidenceDueOn: LocalDate.addDays(TODAY, 30) }] }]);
    const actions = (await auditEventsOf(t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['people.dependant.applied', 'people.designation.applied']));
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.designation.changed.v1')));
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('Davi');
    const due = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.designationEvidenceDue')));
    expect(due).toHaveLength(1);
  });

  it('refused by HR stays out of force and the person sees the outcome', async () => {
    const w = await world();
    const proposed = await proposeDependant(w.ana.user.ctx, child);
    await decide(w, w.hr.user, proposed.approvalCaseId, 'rejected');
    expect((await myDependants(w.ana.user.ctx, {})).items).toMatchObject([{ id: proposed.id, state: 'rejected' }]);
  });
});

describe('a registered purpose', () => {
  it('validates its required fields, its relations and its evidence, and renews the evidence on its period', async () => {
    const w = await world();
    const { t, ana, bruno, hr } = w;
    const purpose = testPurpose('test.school_allowance');
    const saved = await saveDependant(hr.user.ctx, { personId: ana.personId, ...child });
    const spouse = await saveDependant(hr.user.ctx, { personId: ana.personId, name: 'Rui Costa Lima', birthDate: LocalDate.parse('1987-01-01'), relation: 'spouse_or_partner' });
    const base = { dependantId: saved.id, purpose, scope: 'relationship' as const, relationshipId: ana.relationshipId, validFrom: TODAY };

    await expect(designate(hr.user.ctx, { ...base, data: { colour: 'azul' } })).rejects.toMatchObject({
      code: 'invalid_input',
      details: { rule: 'purpose_fields', issues: expect.arrayContaining([expect.objectContaining({ path: ['data', 'school_year'], code: 'purpose_field_required' }), expect.objectContaining({ path: ['data', 'colour'] })]) },
    });
    await expect(designate(hr.user.ctx, { ...base, dependantId: spouse.id, data: { school_year: '5º ano' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'relation_not_allowed' } });
    const address = await storeDocument(t.ctx, { type: 'proof_of_address', personId: ana.personId, legalEntityId: w.legalEntityId, dataClass: 'personal_identity', file: pdf('conta') });
    const someoneElse = await storeDocument(t.ctx, { type: 'education_certificate', personId: bruno.personId, legalEntityId: w.legalEntityId, dataClass: 'personal_identity', file: pdf('outro') });
    await expect(designate(hr.user.ctx, { ...base, data: { school_year: '5º ano' }, evidence: [address.id] })).rejects.toMatchObject({ details: { rule: 'evidence_type' } });
    await expect(designate(hr.user.ctx, { ...base, data: { school_year: '5º ano' }, evidence: [someoneElse.id] })).rejects.toMatchObject({ details: { rule: 'evidence_not_found' } });

    const designated = await designate(hr.user.ctx, { ...base, data: { school_year: '5º ano' } });
    expect(designated.designation).toMatchObject({ state: 'active', evidenceDueOn: LocalDate.addDays(TODAY, 30), evidenceStatus: 'due_soon', data: { school_year: '5º ano' } });
    const statement = await storeDocument(t.ctx, { type: 'education_certificate', personId: ana.personId, legalEntityId: w.legalEntityId, dataClass: 'personal_identity', file: pdf('matricula') });
    const held = await addDesignationEvidence(hr.user.ctx, { id: designated.designation.id, documentId: statement.id }, { expectedVersion: designated.designation.version });
    expect(held.designation).toMatchObject({ evidence: [statement.id], evidenceDueOn: LocalDate.addMonths(TODAY, 6), evidenceStatus: 'held' });
  });

  it('refuses a purpose nobody registered, and the demonstration purpose outside a demo Organization', async () => {
    const { ana, hr } = await world();
    const saved = await saveDependant(hr.user.ctx, { personId: ana.personId, ...child });
    for (const purpose of ['test.nobody', 'people.demo_school_support']) {
      await expect(designate(hr.user.ctx, { dependantId: saved.id, purpose, scope: 'relationship', relationshipId: ana.relationshipId, validFrom: TODAY }))
        .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_purpose' } });
    }
    expect((await dependantsOf(hr.user.ctx, { personId: ana.personId })).purposes.map(item => item.key)).not.toContain('people.demo_school_support');
  });
});

describe('an exclusive purpose', () => {
  it('claimed by two employed parents for the same child returns the warning, without naming the other parent', async () => {
    const { ana, bruno, hr } = await world();
    const purpose = testPurpose('test.exclusive_allowance', { exclusivity: 'warn', evidence: { required: false, dueDays: 0, periodicityMonths: null, documentTypes: [] } });
    const shared = { name: 'Benício Maia Fonseca', birthDate: LocalDate.parse('2018-03-01'), relation: 'child' };
    const first = await saveDependant(hr.user.ctx, { personId: ana.personId, ...shared });
    const second = await saveDependant(hr.user.ctx, { personId: bruno.personId, ...shared, name: 'BENÍCIO maia fonseca' });
    const one = await designate(hr.user.ctx, { dependantId: first.id, purpose, scope: 'relationship', relationshipId: ana.relationshipId, validFrom: TODAY, data: { school_year: '2º ano' } });
    expect(one.warnings).toEqual([]);
    const two = await designate(hr.user.ctx, { dependantId: second.id, purpose, scope: 'relationship', relationshipId: bruno.relationshipId, validFrom: TODAY, data: { school_year: '2º ano' } });
    expect(two.warnings).toEqual([{ code: 'exclusive_purpose_claimed', i18nKey: 'huvela.people.identity_dependants.warnings.exclusive_purpose_claimed', count: 1 }]);
    expect(JSON.stringify(two)).not.toContain(ana.personId);
  });

  it('that blocks refuses the second claim', async () => {
    const { ana, bruno, hr } = await world();
    const purpose = testPurpose('test.blocking_allowance', { exclusivity: 'block', evidence: { required: false, dueDays: 0, periodicityMonths: null, documentTypes: [] } });
    const first = await saveDependant(hr.user.ctx, { personId: ana.personId, ...child });
    const second = await saveDependant(hr.user.ctx, { personId: bruno.personId, ...child });
    await designate(hr.user.ctx, { dependantId: first.id, purpose, scope: 'relationship', relationshipId: ana.relationshipId, validFrom: TODAY, data: { school_year: '5º ano' } });
    await expect(designate(hr.user.ctx, { dependantId: second.id, purpose, scope: 'relationship', relationshipId: bruno.relationshipId, validFrom: TODAY, data: { school_year: '5º ano' } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'exclusive_purpose_claimed' } });
  });
});

describe('typed errors and versions', () => {
  it('name the field of an invalid Dependant, and refuse a stale version', async () => {
    const { ana, hr } = await world();
    await expect(saveDependant(hr.user.ctx, { personId: ana.personId, ...child, relation: 'cousin' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_relation', issues: [{ path: ['relation'] }] } });
    await expect(saveDependant(hr.user.ctx, { personId: ana.personId, ...child, birthDate: LocalDate.addDays(TODAY, 1) }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'birth_date_future' } });
    await expect(saveDependant(hr.user.ctx, { personId: ana.personId, ...child, name: ' ' })).rejects.toMatchObject({ details: { rule: 'name_required' } });
    const saved = await expectAuditEvent(hr.user, { action: 'people.dependant.saved', subject: { kind: 'people_dependant', personId: ana.personId } },
      () => saveDependant(hr.user.ctx, { personId: ana.personId, ...child }));
    await saveDependant(hr.user.ctx, { personId: ana.personId, ...child, id: saved.id, name: 'Davi R. Costa' }, { expectedVersion: saved.version });
    await expect(saveDependant(hr.user.ctx, { personId: ana.personId, ...child, id: saved.id }, { expectedVersion: saved.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });
});

/** A Brazilian Legal Entity with a drafted relationship for `personId`, so the Statutory Declaration has the pack's fields. */
async function brazilianEntity(t: TestContext, personId: Id): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('dependants-protected-test:company'), 1),
    legalName: 'Empresa Teste Declarações Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await draftRelationship(t.ctx, { personId, legalEntityId: entity.id, kind: 'employee', start: LocalDate.parse('2026-12-01'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity.id) });
  return entity.id;
}

describe('Statutory Declarations and Quota Eligibility', () => {
  it('records a declaration from the pack\'s table, keeps history, and maps a declined answer only through the pack', async () => {
    const { t, ana, specialist } = await world();
    const entity = await brazilianEntity(t, ana.personId);
    await grantFor(t, specialist.user, { capabilities: ['huvela.people.view', 'huvela.protected.read', 'huvela.protected.manage'], dataClasses: ['personal_identity', 'protected'], legalEntityIds: [entity] });
    const base = { personId: ana.personId, legalEntityId: entity, field: 'racaCor', source: 'self' as const, declaredOn: TODAY };
    await expect(recordStatutoryDeclaration(specialist.user.ctx, { ...base, answer: 'value', value: '99' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_value' } });
    await expect(recordStatutoryDeclaration(specialist.user.ctx, { ...base, field: 'religion', answer: 'declined' })).rejects.toMatchObject({ details: { rule: 'unknown_field' } });
    const first = await expectAuditEvent(specialist.user, { action: 'people.statutory_declaration.recorded', subject: { kind: 'people_statutory_declaration', personId: ana.personId } },
      () => recordStatutoryDeclaration(specialist.user.ctx, { ...base, answer: 'value', value: '3' }));
    const race = first.declarations.find(item => item.legalEntityId === entity)!.fields.find(field => field.code === 'racaCor')!;
    expect(race.current).toMatchObject({ answer: 'value', value: '3', officialCode: '3', source: 'self' });
    await expect(recordStatutoryDeclaration(specialist.user.ctx, { ...base, answer: 'declined' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    const declined = await recordStatutoryDeclaration(specialist.user.ctx, { ...base, answer: 'declined', source: 'transcribed' }, { expectedVersion: race.current!.version });
    const after = declined.declarations.find(item => item.legalEntityId === entity)!.fields.find(field => field.code === 'racaCor')!;
    expect(after.current).toMatchObject({ answer: 'declined', value: null, officialCode: '6', source: 'transcribed' });
    expect(after.history).toHaveLength(1);
    const trail = JSON.stringify(await auditEventsOf(t));
    expect(trail).not.toMatch(/"(to|from)":"3"/);
  });

  it('records a write-only transcription as unverified until a matching Quota Assessment supersedes it', async () => {
    const { t, ana, hr, specialist, legalEntityId } = await world();
    const base = { personId: ana.personId, legalEntityId, assessedOn: LocalDate.addMonths(TODAY, -2) };
    await expect(recordQuotaEligibility(specialist.user.ctx, { ...base, status: 'eligible' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'basis_required' } });
    const transcription = { kind: 'transcribed', qualification: 'rehabilitated', assessorName: 'Dra. Teresa Quintal', council: 'CRM-SP', registration: '12345', file: pdf('certificado') } as const;
    await expect(recordQuotaEligibility(hr.user.ctx, { ...base, status: 'eligible', basis: transcription })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(recordQuotaEligibility(specialist.user.ctx, { ...base, status: 'eligible', basis: { ...transcription, registration: ' ' } })).rejects.toMatchObject({ code: 'invalid_input' });
    const recorded = await expectAuditEvent(specialist.user, { action: 'people.quota_eligibility.recorded', subject: { kind: 'people_quota_eligibility', personId: ana.personId } },
      () => recordQuotaEligibility(specialist.user.ctx, { ...base, status: 'eligible', basis: transcription }));
    expect(recorded.quotas).toMatchObject([{ status: 'eligible', basis: 'rehabilitated', source: 'transcribed', verification: 'unverified', validUntil: null }]);
    const current = recorded.quotas[0]!;
    const sent = (await myDocuments(specialist.user.ctx, {})).sent.find(item => item.documentId === current.evidenceDocumentId);
    expect(sent).toBeDefined();
    await expect(readLink(specialist.user.ctx, { versionId: sent!.versionId })).rejects.toMatchObject({ details: { rule: 'documents.write_only' } });

    const assessmentId = newId();
    const assessment = { kind: 'quota_assessment', assessmentId } as const;
    const input = { ...base, status: 'eligible' as const, basis: assessment };
    await expect(recordQuotaEligibility(specialist.user.ctx, input, { expectedVersion: current.version })).rejects.toMatchObject({ details: { rule: 'assessment_not_found' } });
    undo.push(registerQuotaAssessmentSource(async (ctx, ref) =>
      ctx.organization.id === t.organization.id && ref.assessmentId === assessmentId && ref.personId === ana.personId && ref.legalEntityId === legalEntityId
        ? { status: 'eligible', qualification: 'rehabilitated', assessedOn: TODAY, validUntil: LocalDate.addDays(TODAY, 20) }
        : null));
    await expect(recordQuotaEligibility(specialist.user.ctx, { ...input, personId: hr.personId })).rejects.toMatchObject({ details: { rule: 'assessment_not_found' } });
    await expect(recordQuotaEligibility(specialist.user.ctx, input, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    const verified = await expectAuditEvent(specialist.user, { action: 'people.quota_eligibility.recorded', subject: { kind: 'people_quota_eligibility', personId: ana.personId } },
      () => recordQuotaEligibility(specialist.user.ctx, input, { expectedVersion: current.version }));
    expect(verified.quotas[0]).toMatchObject({ status: 'eligible', source: 'quota_assessment', assessmentId, verification: 'verified', expiring: true, evidenceDocumentId: null });
    const later = await protectedRecordOf(specialist.user.ctx, { personId: ana.personId, on: LocalDate.addDays(TODAY, 21) });
    expect(later.quotas[0]).toMatchObject({ recordedStatus: 'eligible', status: 'expired', expiring: false });
    const columns = Object.keys((await t.db.select().from(peopleQuotaEligibility))[0]!);
    expect(columns.some(name => /diagnos|clinical|note|text/i.test(name))).toBe(false);
    const due = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.quotaEligibilityExpiring')));
    expect(due).toHaveLength(1);
  });

  it('answers the under-18 trait without returning a birth date, including when it is unknown', async () => {
    const { t, legalEntityId } = await world();
    for (const birthDate of [LocalDate.parse('2008-11-14'), undefined]) {
      const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Lia Nunes de Sá', birthDate } });
      const { relationship } = await draftRelationship(t.ctx, {
        personId: person.id, legalEntityId, kind: 'employee', start: TODAY, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId),
      });
      const relationshipId = relationship.id;
      expect(await under18On(t.ctx, { relationshipId, date: LocalDate.addDays(TODAY, -1) })).toBe(birthDate ? true : 'unknown');
      expect(await under18On(t.ctx, { relationshipId, date: TODAY })).toBe(birthDate ? false : 'unknown');
    }
    expect(await under18On(t.ctx, { relationshipId: newId(), date: TODAY })).toBe('unknown');
  });
});

describe('access cases', () => {
  it('a manager reads none of the five tables', async () => {
    const { t, ana, boss, hr, specialist } = await world();
    await saveDependant(hr.user.ctx, { personId: ana.personId, ...child });
    const legalEntityId = (await dependantsOf(t.ctx, { personId: ana.personId })).scopes[0]!.legalEntityId;
    await recordQuotaEligibility(specialist.user.ctx, { personId: ana.personId, legalEntityId, status: 'pending', assessedOn: TODAY });
    await recordSelfIdentification(ana.user.ctx, { answers: [{ question: 'race', answer: 'value', value: 'brown' }] }, { expectedVersion: 0 });
    const seen = await dependantsOf(boss.user.ctx, { personId: ana.personId });
    expect(seen.items).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('Davi');
    await expect(protectedRecordOf(boss.user.ctx, { personId: ana.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect((await personRecord(boss.user.ctx, { personId: ana.personId })).tabs).not.toContain('identity-protected.statutory');
    const own = await mySelfIdentification(boss.user.ctx, {});
    expect(own.items.every(item => item.answer.state === 'not_asked')).toBe(true);
  });

  it('HR without protected does not get the "Statutory and quota" tab; the specialist does, never on her own record', async () => {
    const { t, ana, specialist } = await world();
    const reader = await t.asUser({ id: 'reader' }, { permissions: ['huvela.people.view', 'huvela.protected.read'] });
    await grantFor(t, reader, { capabilities: ['huvela.people.view', 'huvela.protected.read'], dataClasses: ['directory', 'employment', 'personal_identity'] });
    expect((await personRecord(reader.ctx, { personId: ana.personId })).tabs).not.toContain('identity-protected.statutory');
    await expect(protectedRecordOf(reader.ctx, { personId: ana.personId })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.classes_not_covered' } });
    expect((await personRecord(specialist.user.ctx, { personId: ana.personId })).tabs).toContain('identity-protected.statutory');
    expect((await personRecord(specialist.user.ctx, { personId: specialist.personId })).tabs).not.toContain('identity-protected.statutory');
  });

  it('the Voluntary Self-identification is the person\'s alone: written and read by her, exported to the privacy officer, and to nobody else', async () => {
    const { t, ana, specialist } = await world();
    const recorded = await expectAuditEvent(ana.user, { action: 'people.self_identification.answered', subject: { kind: 'people_self_identification', personId: ana.personId } },
      () => recordSelfIdentification(ana.user.ctx, { answers: [{ question: 'race', answer: 'value', value: 'brown' }, { question: 'sexual_orientation', answer: 'declined' }] }, { expectedVersion: 0 }));
    expect(recorded.items.map(item => [item.question, item.answer.state])).toEqual([
      ['gender_identity', 'not_asked'], ['sexual_orientation', 'declined'], ['race', 'value'], ['disability', 'not_asked'],
    ]);
    await expect(recordSelfIdentification(ana.user.ctx, { answers: [{ question: 'race', answer: 'value', value: 'woman' }] }, { expectedVersion: recorded.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_option' } });

    const logged = async () => (await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'ana'), eq(accessLog.dataClass, 'protected')))).length;
    const before = await logged();
    const mine = await mySelfIdentification(ana.user.ctx, {});
    expect(mine.items.find(item => item.question === 'race')!.answer).toEqual({ state: 'value', value: 'brown' });
    expect(await logged()).toBe(before + 1);

    // A Grant over everyone, with every class and capability, opens no read of it.
    const everything = await t.asUser({ id: 'everything' }, { permissions: 'all' });
    await grantFor(t, everything, { capabilities: ['huvela.people.view', 'huvela.protected.read', 'huvela.protected.manage', 'huvela.self.use'] });
    const reads = [
      await protectedRecordOf(everything.ctx, { personId: ana.personId }),
      await protectedRecordOf(specialist.user.ctx, { personId: ana.personId }),
      await dependantsOf(everything.ctx, { personId: ana.personId }),
      await personRecord(everything.ctx, { personId: ana.personId }),
    ];
    expect(JSON.stringify(reads)).not.toContain('brown');
    await expect(mySelfIdentification(everything.ctx, {})).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'not_linked' } });

    undo.push(registerProcessingDeclarations([...dependantsPrivacy, ...protectedPrivacy].map(declaration => ({ module: 'people', declaration }))));
    const officer = await t.asUser({ id: 'privacy-officer' }, { permissions: ['huvela.privacy.manage'] });
    const exported = await exportFor(officer.ctx, { personId: ana.personId, reason: 'Pedido do titular 2026-07' });
    const self = exported.activities.find(item => item.activity === 'people.self_identification')!;
    expect(JSON.stringify(self.data)).toContain('brown');

    const withdrawn = await withdrawSelfIdentification(ana.user.ctx, {}, { expectedVersion: mine.version });
    expect(withdrawn.items.every(item => item.answer.state === 'not_asked')).toBe(true);
    expect(withdrawn.withdrawnAt).not.toBeNull();
  });

  it('the self rule carries protected without its Permission only on the self-only record, and only for its subject', async () => {
    const { t, ana, boss, hr, specialist } = await world();
    await recordSelfIdentification(ana.user.ctx, { answers: [{ question: 'race', answer: 'value', value: 'brown' }] }, { expectedVersion: 0 });
    const shown = async (viewer: TestContext) => (await selfIdentificationAbout(viewer.ctx, { personId: ana.personId })).filter(row => !row.accessHidden.includes('value')).map(row => row.value);
    const writes = (viewer: TestContext) => mayWriteSelfIdentification(viewer.ctx, { personId: ana.personId });

    // Self: Ana holds only huvela.self.use, and reads and writes her own record.
    expect(await shown(ana.user)).toEqual(['brown']);
    await expect(writes(ana.user)).resolves.toMatchObject({ allowedBy: { rule: 'access.self' } });
    // Only there: her own Statutory Declarations and Quota Eligibility still need huvela.protected.read.
    await expect(protectedRecordOf(ana.user.ctx, { personId: ana.personId })).rejects.toMatchObject({ code: 'no_permission' });

    // Her manager (holding huvela.protected.read), HR without protected and the specialist whose
    // Grant carries protected: none reads or writes it.
    for (const viewer of [boss.user, hr.user, specialist.user]) {
      expect(await shown(viewer)).toEqual([]);
      await expect(writes(viewer)).rejects.toMatchObject({ code: 'no_access' });
    }

    // Another Organization, with a Grant over everyone: nothing.
    const other = await t.otherOrganization({ permissions: 'all' });
    await grantFor(other, other, { capabilities: ['huvela.self.use', 'huvela.protected.read', 'huvela.protected.manage'] });
    expect(await shown(other)).toEqual([]);
  });

  it('the person reads her own Dependants under the self rule, and no one else\'s', async () => {
    const { ana, bruno, hr } = await world();
    await saveDependant(hr.user.ctx, { personId: ana.personId, ...child });
    expect((await myDependants(ana.user.ctx, {})).items).toHaveLength(1);
    expect((await myDependants(bruno.user.ctx, {})).items).toEqual([]);
    await expect(dependantsOf(bruno.user.ctx, { personId: ana.personId })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the Processing Registry', () => {
  it('declares Dependants by the basis of each purpose, the declarations and quotas as legal obligations, and the self-identification by consent', () => {
    expect([...dependantsPrivacy, ...protectedPrivacy].map(item => [item.activity, item.legalBasis, item.retention, typeof item.export, typeof item.erase])).toEqual([
      ['people.dependants', 'legal_obligation', 'labour.records', 'function', 'function'],
      ['people.statutory_declarations', 'legal_obligation', 'labour.records', 'function', 'function'],
      ['people.quota_eligibility', 'legal_obligation', 'labour.records', 'function', 'function'],
      ['people.self_identification', 'consent', 'people.self_identification', 'function', 'function'],
      ['people.composition_releases', 'legitimate_interest', 'people.composition_releases', 'function', 'undefined'],
    ]);
  });
});

describe('the demo', () => {
  it('gives a parent a spouse and two designated children, the shared child warning, and Quota Eligibility with no clinical text', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-dependants', demo: { dependsOn: ['people-relationships'], seed: dependantsDemo.seed } },
        { module: 'people-protected', demo: { dependsOn: ['people-relationships'], seed: protectedDemo.seed } },
      ],
    });
    const dependants = await t.db.select().from(peopleDependant).where(eq(peopleDependant.organizationId, t.organization.id));
    const designations = await t.db.select().from(peopleDependantDesignation).where(eq(peopleDependantDesignation.organizationId, t.organization.id));
    expect(dependants).toHaveLength(5);
    expect(dependants.every(row => row.identifierValue === null)).toBe(true);
    expect(dependants.filter(row => !designations.some(item => item.dependantId === row.id))).toHaveLength(1);
    expect(designations).toHaveLength(4);
    expect(designations.some(row => row.evidenceDueOn !== null && LocalDate.daysBetween(TODAY, row.evidenceDueOn) <= 30)).toBe(true);
    const quotas = await t.db.select().from(peopleQuotaEligibility).where(eq(peopleQuotaEligibility.organizationId, t.organization.id));
    expect(quotas.filter(row => row.status === 'eligible')).toMatchObject([{ status: 'eligible', basis: 'certified_disability', source: 'transcribed' }]);
    expect(quotas.filter(row => row.status === 'pending')).toMatchObject([{ basis: null, source: null }, { basis: null, source: null }]);
  }, 180_000);
});

/** A Person with a confirmed relationship in a Legal Entity, made by the arranging user. */
async function arrangedPerson(t: TestContext, legalEntityId: Id): Promise<Id> {
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: START, contractTerms: {}, facts: await placementFacts(t, legalEntityId) });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
  return person.id;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/dependants',
  route: dependantsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'GET', params: { personId: await arrangedPerson(t, legalEntityId!) } };
  },
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      const personId = await arrangedPerson(t, subject.legalEntityId);
      await saveDependant(t.ctx, { personId, name: 'Matriz Dependente', birthDate: LocalDate.parse('2015-01-01'), relation: 'child' });
      return { request: { method: 'GET', params: { personId } }, markers: [personId, 'Matriz Dependente'] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['personal_identity'],
    fields: ['name', 'birthDate', 'relation'],
    arrange: async (t, subject) => {
      const personId = await arrangedPerson(t, subject.legalEntityId);
      await saveDependant(t.ctx, { personId, name: 'Matriz Dependente', birthDate: LocalDate.parse('2015-01-01'), relation: 'child' });
      return { request: { method: 'GET', params: { personId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/protected',
  route: protectedRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'GET', params: { personId: await arrangedPerson(t, legalEntityId!) } };
  },
  population: {
    capability: 'huvela.protected.read',
    arrange: async (t, subject) => {
      const personId = await arrangedPerson(t, subject.legalEntityId);
      await recordQuotaEligibility(t.ctx, { personId, legalEntityId: subject.legalEntityId, status: 'pending', assessedOn: TODAY });
      return { request: { method: 'GET', params: { personId } }, markers: [personId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/me/self-identification',
  route: mySelfRoute,
  arrange: async (t) => {
    const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
    t.people.addPerson({ personId: person.id, name: 'Matriz Pessoa Teste' });
    await linkFor(t, t, person.id);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.status).toBeGreaterThanOrEqual(400),
});
