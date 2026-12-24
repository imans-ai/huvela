/**
 * Person Sources of the `people` area's `identity/persons` group through its entry point: another
 * area creates a Person and writes the groups it lists under its own capability, without any people
 * capability; another group is refused; duplicate proposals name only Persons the actor reaches,
 * and a contact held outside that reach is a flag naming nobody; the audit events.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  confirmRelationship, createPerson, createPersonFromSource, draftRelationship, listPeople, personalData, personSourceDuplicates, registerPersonSource,
} from '../../../server/areas/people';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { placementFacts } from './placement';
import { type TestContext, auditEventsOf, createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';

const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
// The real recruiting.manage grant now travels through Candidacies, not Employment Relationships.
const RECRUITING = 'huvela.recruiting.configure';
const SOURCE = 'recruiting.test_candidate';
const START = LocalDate.parse('2024-01-02');

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()!();
});

function candidateSource(): void {
  undo.push(registerPersonSource({ id: SOURCE, capability: RECRUITING, groups: ['personal_email', 'personal_phone'] }));
}

interface World {
  readonly t: TestContext;
  readonly plant: Id;
  readonly office: Id;
  /** A recruiter holding only the recruiting capability, with a Grant over the plant. */
  readonly recruiter: TestContext;
}

async function world(): Promise<World> {
  candidateSource();
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: [...PEOPLE, RECRUITING] });
  const [plant, office] = await testLegalEntities(t, 2);
  const recruiter = await t.asUser({ id: 'recruiter' }, { permissions: [RECRUITING] });
  await grantFor(t, recruiter, { capabilities: [RECRUITING], legalEntityIds: [plant!] });
  return { t, plant: plant!, office: office!, recruiter };
}

/** An employee of a Legal Entity with a personal e-mail, created by the specialist. */
async function employee(t: TestContext, legalEntityId: Id, legalName: string, email: string): Promise<Id> {
  const { person } = await createPersonFromSource(t.ctx, { source: SOURCE, identity: { legalName, birthDate: LocalDate.parse('1990-05-02') }, contact: { personal_email: { personalEmail: email } } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: START, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
  return person.id;
}

const candidate = { legalName: 'Juliana Andrade Ribeiro' };

describe('creating a Person from a source', () => {
  it('creates the Person and writes the source\'s groups under its capability, without a people capability', async () => {
    const { t, plant, recruiter } = await world();
    await expect(createPerson(recruiter.ctx, { civilIdentity: candidate })).rejects.toMatchObject({ code: 'no_permission' });
    const created = await expectAuditEvent(recruiter, {
      action: 'people.person.created',
      subject: { kind: 'person' },
      reason: `person-source:${SOURCE}`,
    }, () => createPersonFromSource(recruiter.ctx, {
      source: SOURCE,
      identity: candidate,
      contact: { personal_email: { personalEmail: 'Juliana.Ribeiro@Pessoal.example' }, personal_phone: { personalPhone: '+55 00 98000-0101' } },
      legalEntityId: plant,
    }));
    expect(created).toMatchObject({ person: { displayName: 'Juliana Ribeiro', version: 1 }, candidates: [], unreachableMatch: false });
    const actions = (await auditEventsOf(t)).filter(event => event.subject.personId === created.person.id).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['people.person.created', 'people.civil_identity.changed', 'people.contact.changed']));
    const data = await personalData(t.ctx, { personId: created.person.id });
    expect(data.contact).toMatchObject({ personalEmail: 'juliana.ribeiro@pessoal.example', personalPhone: '+55 00 98000-0101' });
  });

  it('refuses a group the source does not list, and creates nothing', async () => {
    const { t, plant, recruiter } = await world();
    const address = { type: 'residential', line1: 'Rua das Acácias Imaginárias, 10', city: 'Campinas', country: 'BR' };
    await expect(createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: candidate, contact: { address }, legalEntityId: plant }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.identity_persons.errors.group_not_in_source', details: { issues: [{ path: ['contact', 'address'] }] } });
    await expect(personSourceDuplicates(recruiter.ctx, { source: SOURCE, identity: candidate, contact: { address } })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    expect((await listPeople(t.ctx, {})).total).toBe(0);
  });

  it('needs the source\'s capability and a Grant covering the Legal Entity it is created for', async () => {
    const { t, plant, office, recruiter } = await world();
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.people.manage'] });
    await grantFor(t, outsider, { capabilities: PEOPLE });
    await expect(createPersonFromSource(outsider.ctx, { source: SOURCE, identity: candidate })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: candidate, legalEntityId: office })).rejects.toMatchObject({ code: 'no_access' });
    await expect(createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: candidate })).rejects.toMatchObject({ code: 'no_access' });
    expect((await listPeople(t.ctx, {})).total).toBe(0);
    await createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: candidate, legalEntityId: plant });
    expect((await listPeople(t.ctx, {})).total).toBe(1);
  });

  it('refuses invalid values of a listed group with the field named', async () => {
    const { plant, recruiter } = await world();
    await expect(createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: candidate, contact: { personal_email: { personalEmail: 'not an address' } }, legalEntityId: plant }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    await expect(createPersonFromSource(recruiter.ctx, { source: SOURCE, identity: { legalName: '  ' }, legalEntityId: plant }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['legalName'] }] } });
  });
});

describe('duplicate proposals of a source', () => {
  it('names only Persons the actor reaches, and flags a contact held outside that reach', async () => {
    const { t, plant, office, recruiter } = await world();
    const reached = await employee(t, plant, 'Marcos Tavares Lima', 'marcos.lima@pessoal.example');
    await employee(t, office, 'Sandra Pires Moura', 'sandra.moura@pessoal.example');

    const inside = await personSourceDuplicates(recruiter.ctx, { source: SOURCE, identity: { legalName: 'Marcos T. Lima' }, contact: { personal_email: { personalEmail: 'marcos.lima@pessoal.example' } } });
    expect(inside).toEqual({ candidates: [expect.objectContaining({ personId: reached, everydayName: 'Marcos Lima', reasons: ['email'] })], unreachableMatch: false });

    const outside = await createPersonFromSource(recruiter.ctx, {
      source: SOURCE,
      identity: { legalName: 'Sandra P. Moura' },
      contact: { personal_email: { personalEmail: 'sandra.moura@pessoal.example' } },
      legalEntityId: plant,
    });
    expect(outside).toMatchObject({ candidates: [], unreachableMatch: true });
    expect(JSON.stringify(outside)).not.toContain('Pires');

    // The specialist, whose Grant spans the Organization, is proposed both.
    const all = await personSourceDuplicates(t.ctx, { source: SOURCE, identity: { legalName: 'Sandra P. Moura' }, contact: { personal_email: { personalEmail: 'sandra.moura@pessoal.example' } } });
    expect(all.candidates.map(item => item.everydayName).sort()).toEqual(['Sandra Moura', 'Sandra Moura']);
    expect(all.unreachableMatch).toBe(false);
  });

  it('proposes nothing for a draft without a name, birth date or contact', async () => {
    const { recruiter } = await world();
    expect(await personSourceDuplicates(recruiter.ctx, { source: SOURCE, identity: candidate })).toEqual({ candidates: [], unreachableMatch: false });
  });
});

describe('registering a source', () => {
  it('refuses a malformed id, a shared capability, a civil-identity group and a second registration', () => {
    expect(() => registerPersonSource({ id: 'Recruiting', capability: RECRUITING, groups: [] })).toThrow(TypeError);
    expect(() => registerPersonSource({ id: 'recruiting.self_made', capability: 'huvela.self.use', groups: [] })).toThrow(TypeError);
    expect(() => registerPersonSource({ id: 'recruiting.named', capability: RECRUITING, groups: ['names' as never] })).toThrow(TypeError);
    candidateSource();
    expect(() => registerPersonSource({ id: SOURCE, capability: RECRUITING, groups: [] })).toThrow(TypeError);
  });
});
