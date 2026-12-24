/**
 * Operation group `relationships/external` of the `people` area through the area's entry point: a
 * contractor confirmed without a number and an external worker with its required External Party; a
 * Reporting Line refused on either; either refused as a manager, a Unit Head or an Acting Manager,
 * and managed by nobody; the Contract Coordinator's one read, with no reports and no population;
 * External Parties saved, changed and archived; a Classification Review recorded and audited, never
 * shown to the coordinator; typed errors; a version conflict; the access cases; the Directory
 * badge; the Processing Registry declaration and the demo.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appointActing, appointHead, archiveExternalParty, changeExternalParty, classificationReviewsOf, confirmRelationship, coordinatedContracts, coordinatorChoices,
  createExternalParty, createPerson, directory, draftOptions, draftRelationship, employmentOf, engagementOf, getExternalParty, listExternalParties, listPeople,
  managerOf, myTeam, openClassificationReview, peoplePortAdapter, recordClassificationReview, relationshipsOf, reports,
} from '../../../server/areas/people';
import { privacy as peoplePrivacy } from '../../../server/areas/people/privacy';
import { CLASSIFICATION_QUESTIONS } from '../../../server/areas/people/relationships/external/domain/classification';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { bindStory } from '../../../server/demo/domain/story';
import { story } from '../../../server/demo/story';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import partiesRoute from '../../../server/api/huvela/ui/people/external-parties.get';
import createPartyRoute from '../../../server/api/huvela/ui/people/external-parties.post';
import reviewsRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/classification-reviews.get';
import engagementRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/engagement.get';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities,
} from '../../support';
import { placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.classification_review.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('people', peopleDefaults);

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** A valid CNPJ for a twelve-digit base (the pack checks the digits). */
function cnpj(base: string): string {
  const digit = (digits: string) => {
    const weights = digits.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = [...digits].reduce((total, char, index) => total + Number(char) * weights[index]!, 0);
    const rest = sum % 11;
    return rest < 2 ? '0' : String(11 - rest);
  };
  const first = digit(base);
  return `${base}${first}${digit(`${base}${first}`)}`;
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

async function person(t: TestContext, name = 'Davi'): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Moura ${names}`, givenNames: name, familyNames: `Moura ${names}`, birthDate: day('1985-02-11') } })).id;
}

/** An employee in the unit head mode of the test structure. */
async function hire(t: TestContext, legalEntityId: Id, facts: Readonly<Record<string, unknown>> = {}): Promise<Hired> {
  const personId = await person(t, 'Helena');
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId, facts) });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId };
}

/** The placement of a non-employee relationship: the test structure without a Reporting Line. */
async function engagementFacts(t: TestContext, legalEntityId: Id, options: { assignment?: boolean } = {}): Promise<Record<string, unknown>> {
  const { reporting_line: _line, ...facts } = await placementFacts(t, legalEntityId);
  if (options.assignment !== false) return facts;
  const { assignment: _assignment, ...placed } = facts;
  return { ...placed, cost_allocation: { shares: [{ costCentreId: (await placementStructure(t)).costCentreId, share: '1' }] } };
}

interface World {
  readonly t: TestContext;
  readonly first: Id;
  readonly second: Id;
  /** The employee who coordinates the contracts, with a linked user. */
  readonly coordinator: Hired;
  readonly coordinatorUser: TestContext;
  /** A contractor's own company and an agency. */
  readonly company: Id;
  readonly agency: Id;
}

/** HR (the test user, with the Classification Review Permission), a coordinator, a contractor company and an agency. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const coordinator = await hire(t, first!);
  const coordinatorUser = await t.asUser({ id: 'coordinator', name: 'Helena Coordena' }, { permissions: ['huvela.self.use', 'huvela.team.use', 'huvela.people.view', 'huvela.classification_review.manage'] });
  await linkFor(t, coordinatorUser, coordinator.personId);
  names += 1;
  const company = await createExternalParty(t.ctx, { type: 'organization', name: `Moura Sistemas ${names}`, country: 'BR', taxIdKind: 'cnpj', taxId: cnpj(`1122233${String(names).padStart(3, '0')}01`), roles: ['contractor_company'] });
  const agency = await createExternalParty(t.ctx, { type: 'organization', name: `Agência Brisa ${names}`, country: 'BR', taxIdKind: 'cnpj', taxId: cnpj(`4455566${String(names).padStart(3, '0')}01`), roles: ['agency'] });
  await drainOutbox(t.ctx);
  return { t, first: first!, second: second!, coordinator, coordinatorUser, company: company.id, agency: agency.id };
}

async function engage(w: World, input: { kind: 'contractor' | 'external_worker'; externalPartyId?: Id | null; coordinatorId?: Id | null; facts?: Record<string, unknown> }) {
  const personId = await person(w.t);
  return draftRelationship(w.t.ctx, {
    personId,
    legalEntityId: w.first,
    kind: input.kind,
    start: day('2025-03-03'),
    contractTerms: {
      contractType: 'indefinite',
      externalPartyId: input.externalPartyId === undefined ? (input.kind === 'contractor' ? w.company : w.agency) : input.externalPartyId,
      coordinatorRelationshipId: input.coordinatorId === undefined ? w.coordinator.id : input.coordinatorId,
      serviceDescription: 'Manutenção do aplicativo de pedidos',
    },
    facts: input.facts ?? await engagementFacts(w.t, w.first, { assignment: input.kind === 'contractor' }),
  });
}

/** Drafts and confirms a contractor or an external worker coordinated by the world's coordinator. */
async function engaged(w: World, kind: 'contractor' | 'external_worker'): Promise<Hired> {
  const drafted = await engage(w, { kind });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId: drafted.relationship.personId, legalEntityId: w.first };
}

const errorRules = (findings: readonly { severity: string; labelKey: string }[]) => findings.filter(item => item.severity === 'error').map(item => item.labelKey.split('.').pop());

/** Every question answered `no`. */
const allAnswered = () => Object.fromEntries(CLASSIFICATION_QUESTIONS.map(question => [question.code, { answer: 'no' as const, note: null }]));

describe('a contractor and an external worker', () => {
  it('confirms a contractor without a Registration Number and refuses a typed one', async () => {
    const w = await world();
    const drafted = await engage(w, { kind: 'contractor' });
    expect(errorRules(drafted.findings)).toEqual([]);
    await expect(confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id, registrationNumber: '000123' }, { expectedVersion: drafted.relationship.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'no_registration_for_kind' } });
    const confirmed = await expectAuditEvent(w.t, { action: 'people.relationship.confirmed' }, () =>
      confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version }));
    expect(confirmed.relationship).toMatchObject({ recordState: 'confirmed', registrationNumber: null, kind: 'contractor' });
    const options = await draftOptions(w.t.ctx, { legalEntityId: w.first });
    expect(options.kinds.filter(item => item.numbered).map(item => item.kind)).not.toContain('contractor');
    expect(options.kinds.find(item => item.kind === 'external_worker')).toMatchObject({ numbered: false });
  });

  it('requires the External Party of an external worker, with a fitting role, and confirms it once named', async () => {
    const w = await world();
    const missing = await engage(w, { kind: 'external_worker', externalPartyId: null });
    expect(errorRules(missing.findings)).toEqual(['external_party_required_external_worker']);
    await expect(confirmRelationship(w.t.ctx, { relationshipId: missing.relationship.id }, { expectedVersion: missing.relationship.version })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const wrongRole = await engage(w, { kind: 'external_worker', externalPartyId: w.company });
    expect(errorRules(wrongRole.findings)).toEqual(['external_party_role_external_worker']);

    const worker = await engaged(w, 'external_worker');
    const read = await engagementOf(w.t.ctx, { relationshipId: worker.id });
    expect(read).toMatchObject({ kind: 'external_worker', nonEmployee: true, externalParty: { id: w.agency, roles: ['agency'] }, coordinator: { relationshipId: w.coordinator.id }, mayReview: true });
    expect((await relationshipsOf(w.t.ctx, { personId: worker.personId }))[0]).toMatchObject({ registrationNumber: null });
  });

  it('refuses a Reporting Line on either and requires a Contract Coordinator of the same Legal Entity instead', async () => {
    const w = await world();
    for (const kind of ['contractor', 'external_worker'] as const) {
      const withLine = await engage(w, { kind, facts: await placementFacts(w.t, w.first, { reporting_line: { mode: 'explicit', managerRelationshipId: w.coordinator.id } }) });
      expect(errorRules(withLine.findings)).toEqual(['group_refused_for_kind']);
      const uncoordinated = await engage(w, { kind, coordinatorId: null });
      expect(errorRules(uncoordinated.findings)).toEqual(['coordinator_required']);
    }
    const abroad = await hire(w.t, w.second);
    expect(errorRules((await engage(w, { kind: 'contractor', coordinatorId: abroad.id })).findings)).toEqual(['coordinator_other_legal_entity']);
    const contractor = await engaged(w, 'contractor');
    expect(errorRules((await engage(w, { kind: 'external_worker', coordinatorId: contractor.id })).findings)).toEqual(['coordinator_kind']);
    // An employee names no coordinator.
    const personId = await person(w.t);
    const employee = await draftRelationship(w.t.ctx, {
      personId, legalEntityId: w.first, kind: 'employee', start: day('2025-03-03'), contractTerms: { contractType: 'indefinite', coordinatorRelationshipId: w.coordinator.id }, facts: await placementFacts(w.t, w.first),
    });
    expect(errorRules(employee.findings)).toEqual(['coordinator_not_for_kind']);
  });

  it('refuses either as a manager, a Unit Head or an Acting Manager, and is managed by nobody', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const worker = await engaged(w, 'external_worker');
    const structure = await placementStructure(w.t);
    for (const candidate of [contractor, worker]) {
      const personId = await person(w.t);
      const report = await draftRelationship(w.t.ctx, {
        personId, legalEntityId: w.first, kind: 'employee', start: day('2025-03-03'), contractTerms: { contractType: 'indefinite' },
        facts: await placementFacts(w.t, w.first, { reporting_line: { mode: 'explicit', managerRelationshipId: candidate.id } }),
      });
      expect(errorRules(report.findings)).toEqual(['manager_may_not_manage']);
      await expect(appointHead(w.t.ctx, { unitId: structure.unitId, relationshipId: candidate.id, from: day('2026-12-01') })).rejects.toMatchObject({ details: { rule: 'may_not_manage' } });
      await expect(appointActing(w.t.ctx, { coveredRelationshipId: w.coordinator.id, relationshipId: candidate.id, from: day('2026-12-01'), until: day('2026-12-20') }))
        .rejects.toMatchObject({ details: { rule: 'may_not_manage' } });
    }
    await drainOutbox(w.t.ctx);
    await appointHead(w.t.ctx, { unitId: structure.unitId, relationshipId: w.coordinator.id, from: day('2024-01-02') });
    await drainOutbox(w.t.ctx);
    for (const candidate of [contractor, worker]) {
      expect(await managerOf(w.t.ctx, { relationshipId: candidate.id, date: TODAY })).toMatchObject({ relationshipId: null, source: 'none' });
    }
  });
});

describe('the Contract Coordinator', () => {
  it('reads the coordinated contracts\' employment basics and nothing else', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const worker = await engaged(w, 'external_worker');
    const read = await coordinatedContracts(w.coordinatorUser.ctx, {});
    expect(read.contracts.map(item => item.relationshipId).sort()).toEqual([contractor.id, worker.id].sort());
    expect(Object.keys(read.contracts[0]!).sort()).toEqual(['end', 'externalParty', 'kind', 'legalEntity', 'name', 'plannedEnd', 'relationshipId', 'serviceDescription', 'start', 'workEmail']);
    expect(JSON.stringify(read)).not.toContain(contractor.personId);
    // Anyone else coordinates nothing.
    expect((await coordinatedContracts(w.t.ctx, {})).contracts).toEqual([]);
  });

  it('has no reports, no team and no population, and "line manager" never resolves to them', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    await drainOutbox(w.t.ctx);
    expect((await reports(w.t.ctx, { relationshipId: w.coordinator.id, date: TODAY })).ids).toEqual([]);
    expect((await myTeam(w.coordinatorUser.ctx, {})).reports).toEqual([]);
    const lineManager = defineQuery('test.lineManager43', async ctx => peoplePortAdapter.managerOf(ctx, { relationshipId: contractor.id, on: TODAY }));
    expect(await lineManager(w.t.ctx, {})).toMatchObject({ relationshipId: null });
    // The coordinator holds the Host Permission but no Grant: the contract is outside their population.
    await expect(employmentOf(w.coordinatorUser.ctx, { personId: contractor.personId })).resolves.toMatchObject({ relationships: [] });
    expect((await listPeople(w.coordinatorUser.ctx, {})).items.map(item => item.id)).not.toContain(contractor.personId);
  });
});

describe('External Parties', () => {
  it('saves, changes and archives a party, with its tax identifier checked by its country\'s pack', async () => {
    const w = await world();
    const school = await expectAuditEvent(w.t, { action: 'people.external_party.created', subject: { kind: 'external_party' } }, () =>
      createExternalParty(w.t.ctx, { type: 'organization', name: '  Instituto   Lumiar ', country: 'br', taxIdKind: 'cnpj', taxId: cnpj('778889990001').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'), roles: ['school'] }));
    expect(school).toMatchObject({ name: 'Instituto Lumiar', country: 'BR', taxIdKind: 'cnpj', taxId: cnpj('778889990001'), roles: ['school'], archived: false, version: 1 });
    expect(school.taxIdFormatted).toMatch(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
    await expect(createExternalParty(w.t.ctx, { type: 'organization', name: 'Outra', country: 'BR', taxIdKind: 'cnpj', taxId: cnpj('778889990001'), roles: ['school'] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tax_id_taken' } });
    await expect(createExternalParty(w.t.ctx, { type: 'organization', name: 'Errada', country: 'BR', taxIdKind: 'cnpj', taxId: '11222333000100', roles: ['school'] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tax_id_check_digits' } });
    await expect(createExternalParty(w.t.ctx, { type: 'organization', name: 'Sem papel', country: 'BR', roles: [] })).rejects.toMatchObject({ details: { rule: 'party_roles' } });
    // A country whose pack offers one kind takes it without being told.
    const supervisor = await createExternalParty(w.t.ctx, { type: 'natural_person', name: 'Rita Sales', country: 'PT', taxId: '123456789', roles: ['school'] });
    expect(supervisor).toMatchObject({ taxIdKind: 'tax_id', type: 'natural_person' });
    // Where the pack offers several, the kind the value is valid for.
    const untyped = await createExternalParty(w.t.ctx, { type: 'organization', name: 'Centro Brivale', country: 'BR', taxId: cnpj('556667770001'), roles: ['training_entity'] });
    expect(untyped.taxIdKind).toBe('cnpj');

    const changed = await changeExternalParty(w.t.ctx, { partyId: school.id, type: 'organization', name: 'Instituto Lumiar de Ensino', country: 'BR', taxIdKind: 'cnpj', taxId: school.taxId, roles: ['school', 'training_entity'] }, { expectedVersion: 1 });
    expect(changed).toMatchObject({ name: 'Instituto Lumiar de Ensino', roles: ['school', 'training_entity'], version: 2 });
    await expect(changeExternalParty(w.t.ctx, { partyId: school.id, type: 'organization', name: 'Velho', country: 'BR', roles: ['school'] }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect((await listExternalParties(w.t.ctx, { text: 'lumiar' })).parties.map(item => item.id)).toEqual([school.id]);
    expect((await listExternalParties(w.t.ctx, { role: 'agency' })).parties.map(item => item.id)).toEqual([w.agency]);

    await expectAuditEvent(w.t, { action: 'people.external_party.archived' }, () => archiveExternalParty(w.t.ctx, { partyId: school.id, archived: true }, { expectedVersion: 2 }));
    expect((await listExternalParties(w.t.ctx, {})).parties.map(item => item.id)).not.toContain(school.id);
    expect((await getExternalParty(w.t.ctx, { partyId: school.id })).archived).toBe(true);
  });

  it('assigns and reads back the four learning, health, safety and assistance roles', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const roles = ['training_provider', 'occupational_clinic', 'safety_consultancy', 'assistance_provider'] as const;
    const party = await expectAuditEvent(t, { action: 'people.external_party.created' },
      () => createExternalParty(t.ctx, { type: 'organization', name: 'Instituto Lumiar', country: 'PT', roles }));
    expect((await getExternalParty(t.ctx, { partyId: party.id })).roles).toEqual(roles);
  });

  it('keeps a role contract terms rely on, and refuses an archived party on new terms', async () => {
    const w = await world();
    await engaged(w, 'external_worker');
    const agency = await getExternalParty(w.t.ctx, { partyId: w.agency });
    await expect(changeExternalParty(w.t.ctx, { partyId: w.agency, type: 'organization', name: agency.name, country: 'BR', taxIdKind: 'cnpj', taxId: agency.taxId, roles: ['provider'] }, { expectedVersion: agency.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'party_role_in_use' } });
    await archiveExternalParty(w.t.ctx, { partyId: w.agency, archived: true }, { expectedVersion: agency.version });
    expect(errorRules((await engage(w, { kind: 'external_worker' })).findings)).toEqual(['external_party_archived']);
  });

  it('are Organization data behind the Host Permission', async () => {
    const w = await world();
    const reader = await w.t.asUser({ id: 'no-manage' }, { permissions: ['huvela.people.view'] });
    await expect(listExternalParties(reader.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(createExternalParty(reader.ctx, { type: 'organization', name: 'X', country: 'PT', roles: ['provider'] })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('name the coordinator candidates of a Legal Entity: employment kinds in force only', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const choices = await coordinatorChoices(w.t.ctx, { legalEntityId: w.first });
    expect(choices.map(item => item.relationshipId)).toContain(w.coordinator.id);
    expect(choices.map(item => item.relationshipId)).not.toContain(contractor.id);
  });
});

describe('the Classification Review', () => {
  it('is opened, answered and concluded by a person, audited, and never changed afterwards', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const opened = await expectAuditEvent(w.t, { action: 'people.classification_review.opened' }, () =>
      openClassificationReview(w.t.ctx, { relationshipId: contractor.id, answers: { works_continuously: { answer: 'yes', note: 'Entregas mensais desde 2025' } } }));
    expect(opened).toMatchObject({ state: 'open', indicators: 1, outcome: null, conclusion: null, version: 1 });
    await expect(openClassificationReview(w.t.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ details: { rule: 'review_already_open' } });
    await expect(recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: { works_continuously: { answer: 'yes' } }, conclude: true, conclusion: 'Sem indícios', outcome: 'no_action' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'review_unanswered' } });
    await expect(recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: { invented: { answer: 'yes' } } }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'review_answer' } });
    // Nothing is concluded automatically: every answer `yes` still needs a conclusion and an outcome.
    const yes = Object.fromEntries(CLASSIFICATION_QUESTIONS.map(question => [question.code, { answer: 'yes' as const }]));
    await expect(recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: yes, conclude: true }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ details: { rule: 'review_conclusion_required' } });
    const answered = await recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: yes }, { expectedVersion: 1 });
    expect(answered).toMatchObject({ state: 'open', indicators: CLASSIFICATION_QUESTIONS.length, outcome: null, version: 2 });
    await expect(recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: allAnswered() }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });

    const concluded = await expectAuditEvent(w.t, { action: 'people.classification_review.concluded' }, () =>
      recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: allAnswered(), conclude: true, conclusion: 'Entregas por projeto, sem subordinação.', outcome: 'no_action', nextReviewOn: day('2027-05-14') }, { expectedVersion: 2 }));
    expect(concluded).toMatchObject({ state: 'concluded', outcome: 'no_action', reviewedOn: TODAY, nextReviewOn: '2027-05-14', unanswered: [] });
    await expect(recordClassificationReview(w.t.ctx, { reviewId: opened.id, answers: allAnswered() }, { expectedVersion: 3 })).rejects.toMatchObject({ details: { rule: 'review_concluded' } });
    const due = await w.t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, 'people.classificationReviewDue'), eq(dueWork.subjectId, contractor.id)));
    expect(due.map(row => row.payload)).toEqual([{ relationshipId: contractor.id, due: '2027-05-14' }]);
    const listed = await classificationReviewsOf(w.t.ctx, { relationshipId: contractor.id });
    expect(listed).toMatchObject({ kind: 'contractor', due: false, reviews: [{ id: opened.id, state: 'concluded' }] });
    expect((await auditEventsOf(w.t, { subjectId: contractor.id })).map(event => event.action)).toEqual(expect.arrayContaining(['people.classification_review.opened', 'people.classification_review.answered', 'people.classification_review.concluded']));
  });

  it('is for contractors and external workers only', async () => {
    const w = await world();
    await expect(openClassificationReview(w.t.ctx, { relationshipId: w.coordinator.id })).rejects.toMatchObject({ details: { rule: 'review_only_non_employee' } });
  });

  it('is invisible without its Permission and to the Contract Coordinator, even with a Grant', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    await openClassificationReview(w.t.ctx, { relationshipId: contractor.id });
    const hr = await w.t.asUser({ id: 'hr-without' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(w.t, hr, { capabilities: ['huvela.people.view', 'huvela.people.manage'] });
    await expect(classificationReviewsOf(hr.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ code: 'no_permission' });
    expect((await engagementOf(hr.ctx, { relationshipId: contractor.id })).mayReview).toBe(false);
    // A Grant carrying the Permission, but without the Permission in its profile, reaches nothing.
    const granted = await w.t.asUser({ id: 'hr-profile-without' }, { permissions: ['huvela.classification_review.manage'] });
    await grantFor(w.t, granted, { capabilities: ['huvela.people.view'] });
    await expect(classificationReviewsOf(granted.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ code: 'not_found' });

    await grantFor(w.t, w.coordinatorUser, { capabilities: ['huvela.people.view', 'huvela.classification_review.manage'] });
    await expect(classificationReviewsOf(w.coordinatorUser.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'people.coordinator_no_review' } });
    await expect(openClassificationReview(w.coordinatorUser.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ code: 'no_access' });
    expect((await engagementOf(w.coordinatorUser.ctx, { relationshipId: contractor.id })).mayReview).toBe(false);
  });

  it('shows on the worklist of reviews due until one is concluded, to holders of its Permission only', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const worker = await engaged(w, 'external_worker');
    const due = async (as: TestContext) => (await listPeople(as.ctx, { worklist: 'relationships-external.reviews_due' })).items.map(item => item.id).sort();
    expect(await due(w.t)).toEqual([contractor.personId, worker.personId].sort());
    const review = await openClassificationReview(w.t.ctx, { relationshipId: worker.id, answers: allAnswered() });
    await recordClassificationReview(w.t.ctx, { reviewId: review.id, answers: allAnswered(), conclude: true, conclusion: 'Prestação pela agência, sem indícios.', outcome: 'no_action' }, { expectedVersion: 1 });
    expect(await due(w.t)).toEqual([contractor.personId]);
    const viewer = await w.t.asUser({ id: 'viewer-worklist' }, { permissions: ['huvela.people.view'] });
    await grantFor(w.t, viewer, { capabilities: ['huvela.people.view'] });
    expect(await due(viewer)).toEqual([]);
    // Confirming the engagement scheduled the first review on its start.
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    const scheduled = await w.t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, 'people.classificationReviewDue'), eq(dueWork.subjectId, contractor.id)));
    expect(scheduled.map(row => row.payload)).toEqual([{ relationshipId: contractor.id, due: '2025-03-03' }]);
  });
});

describe('the Directory', () => {
  it('shows the External Party badge on an external worker\'s card, and nothing else of the contract', async () => {
    const w = await world();
    const worker = await engaged(w, 'external_worker');
    const colleagueOf = await hire(w.t, w.first);
    const viewer = await w.t.asUser({ id: 'colleague' }, { permissions: ['huvela.directory.view'] });
    await linkFor(w.t, viewer, colleagueOf.personId);
    const page = await directory(viewer.ctx, { page: 1, pageSize: 50 });
    const card = page.items.find(item => item.personId === worker.personId);
    const agency = await getExternalParty(w.t.ctx, { partyId: w.agency });
    expect(card?.relationships[0]).toMatchObject({ badge: 'external_worker', externalPartyName: agency.name });
    expect(JSON.stringify(card)).not.toContain(w.coordinator.id);
    const colleague = page.items.find(item => item.personId === w.coordinator.personId);
    expect(colleague?.relationships[0]).toMatchObject({ badge: null, externalPartyName: null });
  });
});

describe('the Processing Registry', () => {
  it('declares Classification Reviews and natural-person External Parties', () => {
    const activities = peoplePrivacy.map(item => item.activity);
    expect(activities).toEqual(expect.arrayContaining(['people.classification_review', 'people.external_party']));
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/external-parties',
  route: partiesRoute,
  arrange: async (t) => {
    await createExternalParty(t.ctx, { type: 'organization', name: 'Agência Matriz', country: 'PT', taxId: '509999990', roles: ['agency'] });
    return { method: 'GET', query: {} };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ parties: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/external-parties',
  route: createPartyRoute,
  arrange: async () => ({ method: 'POST', body: { type: 'organization', name: 'Fornecedora Matriz', country: 'PT', roles: ['provider'] } }),
  anotherOrganization: response => expect(response.status).toBe(201),
});

/** A contractor of the access matrix's subject Legal Entity, with its own coordinator. */
async function matrixContractor(t: TestContext, legalEntityId: Id): Promise<Hired> {
  realPeople(t);
  const coordinator = await hire(t, legalEntityId);
  names += 1;
  const company = await createExternalParty(t.ctx, { type: 'organization', name: `Matriz Sistemas ${names}`, country: 'PT', taxId: String(510000000 + names), roles: ['contractor_company'] });
  const personId = await person(t);
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId,
    kind: 'contractor',
    start: day('2025-03-03'),
    contractTerms: { contractType: 'indefinite', externalPartyId: company.id, coordinatorRelationshipId: coordinator.id },
    facts: await engagementFacts(t, legalEntityId),
  });
  expect(errorRules(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/people/relationships/[relationshipId]/classification-reviews',
  route: reviewsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const contractor = await matrixContractor(t, legalEntityId!);
    return { method: 'GET', params: { relationshipId: contractor.id } };
  },
  population: {
    capability: 'huvela.classification_review.manage',
    arrange: async (t, subject) => {
      const contractor = await matrixContractor(t, subject.legalEntityId);
      const review = await openClassificationReview(t.ctx, { relationshipId: contractor.id });
      return { request: { method: 'GET', params: { relationshipId: contractor.id } }, markers: [review.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/relationships/[relationshipId]/engagement',
  route: engagementRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const contractor = await matrixContractor(t, legalEntityId!);
    return { method: 'GET', params: { relationshipId: contractor.id } };
  },
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      const contractor = await matrixContractor(t, subject.legalEntityId);
      return { request: { method: 'GET', params: { relationshipId: contractor.id } }, markers: [contractor.id] };
    },
  },
});

describe('another Organization', () => {
  it('never reaches a party or a relationship of this one', async () => {
    const w = await world();
    const contractor = await engaged(w, 'contractor');
    const other = await w.t.otherOrganization({ permissions: 'all' });
    await grantFor(other, other, { capabilities: HR });
    await expect(getExternalParty(other.ctx, { partyId: w.agency })).rejects.toMatchObject({ code: 'not_found' });
    await expect(openClassificationReview(other.ctx, { relationshipId: contractor.id })).rejects.toMatchObject({ code: 'not_found' });
    const [entity] = await testLegalEntities(other, 1);
    expect(errorRules((await draftRelationship(other.ctx, {
      personId: await person(other), legalEntityId: entity!, kind: 'external_worker', start: day('2025-03-03'), contractTerms: { contractType: 'indefinite', externalPartyId: w.agency, coordinatorRelationshipId: w.coordinator.id },
    })).findings)).toEqual(expect.arrayContaining(['external_party_unknown', 'coordinator_unknown']));
  });
});

describe('the demo', () => {
  it('seeds a developer engaged through their own company with an open review, and three agency workers with one coordinator', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    realPeople(t);
    await grantFor(t, t, { capabilities: HR });

    const developer = bound.relationship(story.cases.contractorWithClassificationReview);
    expect((await relationshipsOf(t.ctx, { personId: developer.personId })).find(item => item.id === developer.id)).toMatchObject({ kind: 'contractor', recordState: 'confirmed', registrationNumber: null });
    expect((await classificationReviewsOf(t.ctx, { relationshipId: developer.id })).reviews).toEqual([expect.objectContaining({ state: 'open' })]);
    const engagement = await engagementOf(t.ctx, { relationshipId: developer.id });
    expect(engagement.externalParty?.roles).toEqual(['contractor_company']);

    const workers = story.cases.externalWorkers.map(key => bound.relationship(key));
    const coordinators = new Set<Id | undefined>();
    const agencies = new Set<Id | undefined>();
    for (const worker of workers) {
      const read = await engagementOf(t.ctx, { relationshipId: worker.id });
      coordinators.add(read.coordinator?.relationshipId);
      agencies.add(read.externalParty?.id);
    }
    expect(coordinators.size).toBe(1);
    expect(agencies.size).toBe(1);
    expect([...coordinators][0]).toBeTruthy();

    // The intern names the school and the apprentice the training entity, through the core part.
    const parties = (await listExternalParties(t.ctx, {})).parties;
    expect(parties.map(item => item.roles[0]).sort()).toEqual(['agency', 'contractor_company', 'school', 'training_entity']);
  }, 180_000);
});
