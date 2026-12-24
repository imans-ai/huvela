/**
 * Operation group `identity/persons` of the `people` area through its entry point: creating
 * Persons, Identifiers (add, conflict, verify, end, correct), the civil identity as a Timeline
 * (Change and Correction), names for every purpose, the people list and pickers, duplicate
 * candidates, the Person Record frame, the settings store, the Processing Registry export, the demo
 * part, and the access cases as data, which other people tests copy.
 *
 * Until the relationships group contributes its reach, a Person is reached only through an
 * Organization-wide Grant or by themself: a Grant over one Legal Entity reaches nobody here, and
 * that is the "outside the population" viewer of these cases.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  addIdentifier, changeCivilIdentity, changePeopleSetting, civilIdentity, correctIdentifier, createPerson, displayName, displayNames, endIdentifier,
  findDuplicateCandidates, findPersonByIdentifier, identifierSchemes, identifiersOf, listPeople, peopleSettings, personRecord, personsPeoplePort,
  verifyIdentifier,
} from '../../../server/areas/people';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { privacy } from '../../../server/areas/people/identity/persons/privacy';
import { peoplePersonIdentifier } from '../../../server/areas/people/identity/persons/schema';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { accessLog } from '../../../server/kernel/audit/schema';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { LocalDate } from '../../../server/kernel/time';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import listRoute from '../../../server/api/huvela/ui/people/persons.get';
import createRoute from '../../../server/api/huvela/ui/people/persons.post';
import recordRoute from '../../../server/api/huvela/ui/people/persons/[personId].get';
import identifiersRoute from '../../../server/api/huvela/ui/people/persons/[personId]/identifiers.get';
import addIdentifierRoute from '../../../server/api/huvela/ui/people/persons/[personId]/identifiers.post';
import lookupRoute from '../../../server/api/huvela/ui/people/lookup.post';
import { type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];

/** The test user, with an Organization-wide Grant of the people capabilities and every class. */
async function specialist(): Promise<TestContext> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: PEOPLE });
  return t;
}

const helena = { legalName: 'Helena Vasconcelos Prado', givenNames: 'Helena', familyNames: 'Vasconcelos Prado', birthDate: day('1972-03-04') };
const rafaela = { legalName: 'Rafael Moreira Lins', givenNames: 'Rafael', familyNames: 'Moreira Lins', socialName: 'Rafaela Moreira Lins', birthDate: day('1998-01-20') };

async function makeTaxIdUnique(t: TestContext) {
  const [current] = (await peopleSettings(t.ctx, {})).filter(item => item.key === 'identity-persons.primary_scheme');
  await changePeopleSetting(t.ctx, { key: 'identity-persons.primary_scheme', value: 'tax_id' }, { expectedVersion: current!.version });
}

const taxId = (value: string) => ({ scheme: 'tax_id', issuingCountry: 'PT', value });

describe('creating a Person', () => {
  it('creates a Person without an Identifier, with no type or status, and announces it', async () => {
    const t = await specialist();
    const created = await expectAuditEvent(t, {
      action: 'people.person.created',
      subject: { kind: 'person' },
    }, () => createPerson(t.ctx, { civilIdentity: helena }));
    expect(created).toMatchObject({ displayName: 'Helena Prado', personCode: null, version: 1 });
    const record = await personRecord(t.ctx, { personId: created.id });
    expect(record.person).toMatchObject({ id: created.id, displayName: 'Helena Prado', formalName: 'Helena Vasconcelos Prado', initials: 'HP', pack: 'generic', recordsOnly: true });
    expect(Object.keys(record.person)).not.toContain('status');
    expect((await identifiersOf(t.ctx, { personId: created.id })).items).toEqual([]);
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.person.created.v1')));
    expect(events.map(event => event.data)).toEqual([{ personId: created.id }]);
    expect(JSON.stringify(events)).not.toContain('Helena');
  });

  it('allocates a Person Code when the setting is on', async () => {
    const t = await specialist();
    await changePeopleSetting(t.ctx, { key: 'identity-persons.person_code', value: true }, { expectedVersion: 0 });
    const first = await createPerson(t.ctx, { civilIdentity: helena });
    const second = await createPerson(t.ctx, { civilIdentity: rafaela });
    expect([first.personCode, second.personCode]).toEqual(['P000001', 'P000002']);
  });

  it('refuses a Person without a legal name, an unknown code or a birth date in the future, with the field named', async () => {
    const t = await specialist();
    await expect(createPerson(t.ctx, { civilIdentity: { legalName: '  ' } })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['legalName'] }] } });
    await expect(createPerson(t.ctx, { civilIdentity: { ...helena, maritalStatus: 'complicated' } })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['maritalStatus'] }] } });
    await expect(createPerson(t.ctx, { civilIdentity: { ...helena, birthDate: day('2999-01-01') } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'birth_in_future' } });
    await expect(createPerson(t.ctx, { civilIdentity: { ...helena, nationalities: ['Brazil'] } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'country_code' } });
  });

  it('creates a Person with identifiers in one command, or nothing when one conflicts', async () => {
    const t = await specialist();
    await makeTaxIdUnique(t);
    const first = await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('123 456 789')] });
    expect((await identifiersOf(t.ctx, { personId: first.id })).items).toMatchObject([{ scheme: 'tax_id', value: '123456789', unique: true }]);
    await expect(createPerson(t.ctx, { civilIdentity: rafaela, identifiers: [taxId('123-456-789')] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    expect((await listPeople(t.ctx, {})).total).toBe(1);
  });
});

describe('sorting the list', () => {
  const named = (given: string, family: string) => ({ legalName: `${given} ${family}`, givenNames: given, familyNames: family, birthDate: day('1990-01-01') });

  it('orders by the name the list shows, ignoring case and accents, and reverses', async () => {
    const t = await specialist();
    for (const [given, family] of [['Sérgio', 'Bezerra'], ['Fernanda', 'Coutinho'], ['Álvaro', 'Dias'], ['Diego', 'Neves'], ['Beatriz', 'Alves']] as const) {
      await createPerson(t.ctx, { civilIdentity: named(given, family) });
    }
    const shown = async (direction: 'asc' | 'desc') => (await listPeople(t.ctx, { sort: 'name', direction })).items.map(item => item.displayName);
    const ascending = ['Álvaro Dias', 'Beatriz Alves', 'Diego Neves', 'Fernanda Coutinho', 'Sérgio Bezerra'];
    expect(await shown('asc')).toEqual(ascending);
    expect(await shown('desc')).toEqual([...ascending].reverse());
  });
});

describe('identifiers', () => {
  it('adds an identifier, naming the value in the audit event without holding it', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    const added = await expectAuditEvent(t, {
      action: 'people.identifier.added',
      subject: { kind: 'person_identifier', personId: person.id },
      changed: [{ field: 'people_person_identifier.scheme', to: 'passport' }, { field: 'people_person_identifier.issuing_country', to: 'PT' }, 'people_person_identifier.value'],
    }, () => addIdentifier(t.ctx, { personId: person.id, scheme: 'passport', issuingCountry: 'PT', value: 'cb 12 34 56' }));
    expect(added).toMatchObject({ scheme: 'passport', value: 'CB123456', formatted: 'CB123456', unique: false, verifiedAt: null, validity: 'valid', version: 1 });
    const events = await auditEventsOf(t);
    expect(JSON.stringify(events)).not.toContain('CB123456');
  });

  it('returns a collision on a unique scheme as a conflict naming the other Person, and writes nothing', async () => {
    const t = await specialist();
    await makeTaxIdUnique(t);
    const holder = await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('500100200')] });
    const other = await createPerson(t.ctx, { civilIdentity: rafaela });
    const before = await auditEventsOf(t);
    await expect(addIdentifier(t.ctx, { personId: other.id, ...taxId('500.100.200') })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.people.identity_persons.errors.identifier_conflict_named',
      params: { personId: holder.id, name: 'Helena Prado' },
      details: { rule: 'identifier_conflict', conflict: { personId: holder.id, displayName: 'Helena Prado' } },
    });
    expect((await identifiersOf(t.ctx, { personId: other.id })).items).toEqual([]);
    expect(await auditEventsOf(t)).toHaveLength(before.length);
  });

  it('lets two Persons share a value of a scheme that is not unique, but not hold it twice', async () => {
    const t = await specialist();
    const a = await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('777')] });
    const b = await createPerson(t.ctx, { civilIdentity: rafaela, identifiers: [taxId('777')] });
    expect((await identifiersOf(t.ctx, { personId: b.id })).items).toHaveLength(1);
    await expect(addIdentifier(t.ctx, { personId: a.id, ...taxId('777') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'identifier_already_held' } });
  });

  it('gives typed errors for an unknown scheme, a bad value and a bad validity', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    await expect(addIdentifier(t.ctx, { personId: person.id, scheme: 'cpf', issuingCountry: 'PT', value: '1' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_scheme' } });
    await expect(addIdentifier(t.ctx, { personId: person.id, ...taxId('12#3') })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'identifier_format' } });
    await expect(addIdentifier(t.ctx, { personId: person.id, ...taxId('1'), issuingCountry: 'Portugal' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'issuing_country' } });
    await expect(addIdentifier(t.ctx, { personId: person.id, ...taxId('1'), validFrom: day('2025-01-02'), validTo: day('2025-01-01') })).rejects.toMatchObject({ details: { rule: 'validity_order' } });
    await expect(addIdentifier(t.ctx, { personId: '01900000-0000-7000-8000-000000000000' as Id, ...taxId('1') })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('verifies, ends and corrects an identifier, refusing a stale version', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    const added = await addIdentifier(t.ctx, { personId: person.id, scheme: 'passport', issuingCountry: 'PT', value: 'AA111' });
    const verified = await expectAuditEvent(t, { action: 'people.identifier.verified' }, () => verifyIdentifier(t.ctx, { id: added.id }, { expectedVersion: 1 }));
    expect(verified).toMatchObject({ verifiedAt: t.ctx.clock.now(), version: 2 });
    await expect(verifyIdentifier(t.ctx, { id: added.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const ended = await endIdentifier(t.ctx, { id: added.id, on: day('2020-01-31') }, { expectedVersion: 2 });
    expect(ended).toMatchObject({ validTo: day('2020-01-31'), validity: 'ended', version: 3 });
    await expect(correctIdentifier(t.ctx, { id: added.id, value: 'AA112', reason: ' ' }, { expectedVersion: 3 })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    const corrected = await expectAuditEvent(t, { action: 'people.identifier.corrected', reason: 'Typed from the wrong page' }, () =>
      correctIdentifier(t.ctx, { id: added.id, value: 'AA112', reason: 'Typed from the wrong page' }, { expectedVersion: 3 }));
    expect(corrected).toMatchObject({ value: 'AA112', verifiedAt: null, validTo: day('2020-01-31'), version: 1 });
    expect((await identifiersOf(t.ctx, { personId: person.id })).items.map(item => item.value)).toEqual(['AA112']);
    const all = await identifiersOf(t.ctx, { personId: person.id, includeCorrected: true });
    expect(all.items.find(item => item.id === added.id)).toMatchObject({ value: 'AA111', replacedById: corrected.id });
    await expect(verifyIdentifier(t.ctx, { id: added.id })).rejects.toMatchObject({ details: { rule: 'identifier_corrected' } });
  });

  it('finds a Person by exactly one identifier and never by part of it', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('900800700')] });
    expect(await findPersonByIdentifier(t.ctx, taxId('900 800 700'))).toEqual({ personId: person.id, displayName: 'Helena Prado' });
    expect(await findPersonByIdentifier(t.ctx, taxId('900800'))).toBeNull();
    expect(await findPersonByIdentifier(t.ctx, { ...taxId('900800700'), issuingCountry: 'BR' })).toBeNull();
  });

  it('offers the schemes of the issuing country\'s pack with the Organization\'s primary choice', async () => {
    const t = await specialist();
    await makeTaxIdUnique(t);
    const view = await identifierSchemes(t.ctx, { country: 'PT' });
    expect(view).toMatchObject({ country: 'PT', pack: 'generic', recordsOnly: true, organizationChoosesPrimary: true });
    expect(view.schemes.find(scheme => scheme.code === 'tax_id')).toMatchObject({ unique: true, primary: true });
    expect(view.schemes.filter(scheme => scheme.unique)).toHaveLength(1);
  });
});

describe('the civil identity', () => {
  it('records a name change as a Change from its date and keeps the earlier name', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    await expectAuditEvent(t, { action: 'people.civil_identity.changed', subject: { kind: 'person', id: person.id, personId: person.id } }, () =>
      changeCivilIdentity(t.ctx, { personId: person.id, kind: 'change', from: day('2024-06-01'), values: { ...helena, legalName: 'Helena Vasconcelos Prado Lima', familyNames: 'Vasconcelos Prado Lima' } }, { expectedVersion: 1 }));
    const before = await civilIdentity(t.ctx, { personId: person.id, on: day('2024-05-31') });
    const after = await civilIdentity(t.ctx, { personId: person.id, on: day('2024-06-01') });
    expect(before.current).toMatchObject({ legalName: 'Helena Vasconcelos Prado', to: day('2024-06-01') });
    expect(after.current).toMatchObject({ legalName: 'Helena Vasconcelos Prado Lima', kind: 'change', sortName: 'Vasconcelos Prado Lima, Helena' });
    expect(after.history).toHaveLength(2);
    expect(after.version).toBe(2);
    expect((await civilIdentity(t.ctx, { personId: person.id, on: day('1950-01-01') })).current).toEqual({ state: 'unknown', knownFrom: helena.birthDate });
  });

  it('records a Correction with its reason, keeping the corrected value as superseded', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    await expect(changeCivilIdentity(t.ctx, { personId: person.id, kind: 'correction', from: helena.birthDate, values: helena }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expectAuditEvent(t, { action: 'people.civil_identity.corrected', reason: 'Misspelt at admission' }, () =>
      changeCivilIdentity(t.ctx, { personId: person.id, kind: 'correction', from: helena.birthDate, values: { ...helena, legalName: 'Helena Vasconcellos Prado', familyNames: 'Vasconcellos Prado' }, reason: 'Misspelt at admission' }, { expectedVersion: 1 }));
    const read = await civilIdentity(t.ctx, { personId: person.id, includeSuperseded: true });
    expect(read.current).toMatchObject({ legalName: 'Helena Vasconcellos Prado', kind: 'correction', reason: 'Misspelt at admission' });
    expect(read.superseded.map(row => row.legalName)).toContain('Helena Vasconcelos Prado');
  });

  it('changes birth data only by Correction and refuses a stale version', async () => {
    const t = await specialist();
    await testLegalEntities(t, 1);
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    await expect(changeCivilIdentity(t.ctx, { personId: person.id, kind: 'change', from: day('2025-01-01'), values: { ...helena, birthDate: day('1972-03-05') } }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'correction_only', issues: [{ path: ['birthDate'] }] } });
    await changeCivilIdentity(t.ctx, { personId: person.id, kind: 'change', from: day('2025-01-01'), values: { ...helena, maritalStatus: 'married' } }, { expectedVersion: 1 });
    await expect(changeCivilIdentity(t.ctx, { personId: person.id, kind: 'change', from: day('2025-02-01'), values: helena }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('names', () => {
  it('shows the social name for every purpose but legal, from one function', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: rafaela });
    for (const purpose of ['everyday', 'formal', 'sort', 'initials'] as const) {
      const name = (await displayNames(t.ctx, { personIds: [person.id], purpose })).get(person.id)!;
      expect(name).toBe(displayName(rafaela, purpose));
      expect(name).not.toContain('Rafael ');
    }
    expect((await displayNames(t.ctx, { personIds: [person.id], purpose: 'legal' })).get(person.id)).toBe('Rafael Moreira Lins');
    expect(await personsPeoplePort.displayNames(t.ctx, { personIds: [person.id, '01900000-0000-7000-8000-000000000000' as Id], purpose: 'everyday' })).toEqual(new Map([[person.id, 'Rafaela Moreira Lins']]));
  });

  it('finds a Person by the names they go by, never by a civil name a social name hides', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: rafaela });
    expect((await listPeople(t.ctx, { text: 'rafaela lins' })).items.map(item => item.id)).toEqual([person.id]);
    expect((await listPeople(t.ctx, { text: 'rafael' })).items.map(item => item.id)).toEqual([person.id]);
    expect((await listPeople(t.ctx, { text: 'Rafael Moreira' })).items.map(item => item.displayName)).toEqual(['Rafaela Moreira Lins']);
    const picked = await personsPeoplePort.search(t.ctx, { text: 'moreira', on: day('2026-11-14') });
    expect(picked).toEqual([{ personId: person.id, relationshipId: null, displayName: 'Rafaela Moreira Lins' }]);
  });
});

describe('the people list', () => {
  it('sorts by the shown name, pages and counts on the server', async () => {
    const t = await specialist();
    for (const [given, family] of [['Bruno', 'Teixeira'], ['Ana', 'Souza'], ['Carla', 'Abreu']]) {
      await createPerson(t.ctx, { civilIdentity: { legalName: `${given} ${family}`, givenNames: given, familyNames: family } });
    }
    const first = await listPeople(t.ctx, { pageSize: 2 });
    expect(first).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(first.items.map(item => item.displayName)).toEqual(['Ana Souza', 'Bruno Teixeira']);
    expect((await listPeople(t.ctx, { pageSize: 2, page: 2 })).items.map(item => item.displayName)).toEqual(['Carla Abreu']);
    expect((await listPeople(t.ctx, { direction: 'desc' })).items[0]!.displayName).toBe('Carla Abreu');
    await expect(listPeople(t.ctx, { worklist: 'nobody.registered' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_worklist' } });
    await expect(listPeople(t.ctx, { filters: { 'nobody.registered': 'x' } })).rejects.toMatchObject({ details: { rule: 'unknown_filter' } });
  });
});

describe('duplicate candidates', () => {
  it('proposes a similar name with the same birth date, with comparison fields only', async () => {
    const t = await specialist();
    const kelly = await createPerson(t.ctx, { civilIdentity: { legalName: 'Kelly Cristina Batalha', birthDate: day('1996-04-21') } });
    const twin = await createPerson(t.ctx, { civilIdentity: { legalName: 'Kelly Christina Batalha', birthDate: day('1996-04-21') } });
    await createPerson(t.ctx, { civilIdentity: { legalName: 'Kelly Cristina Batalha', birthDate: day('1990-01-01') } });
    const { candidates } = await findDuplicateCandidates(t.ctx, { personId: kelly.id });
    expect(candidates).toEqual([{ personId: twin.id, everydayName: 'Kelly Batalha', birthDate: day('1996-04-21'), reasons: ['name_and_birth_date'], score: expect.any(Number) }]);
    const draft = await findDuplicateCandidates(t.ctx, { draft: { legalName: 'Kelly C. Batalha', birthDate: day('1996-04-21') } });
    expect(draft.candidates.map(candidate => candidate.personId).sort()).toEqual([kelly.id, twin.id].sort());
  });
});

describe('the Person Record frame', () => {
  it('lists only the tabs whose rule passes for the viewer', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    expect((await personRecord(t.ctx, { personId: person.id })).tabs).toEqual(expect.arrayContaining(['identity-persons.overview', 'identity-persons.personal']));
    const viewer = await t.asUser({ id: 'directory-only' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, viewer, { capabilities: ['huvela.people.view'], dataClasses: ['directory', 'employment'] });
    const record = await personRecord(viewer.ctx, { personId: person.id });
    expect(record.tabs).toContain('identity-persons.overview');
    expect(record.tabs).not.toContain('identity-persons.personal');
    expect(record.person.displayName).toBe('Helena Prado');
  });

  it('is the no-access state for a Person outside the population and not found for none', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    const [entity] = await testLegalEntities(t, 1);
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, outsider, { capabilities: ['huvela.people.view'], legalEntityIds: [entity!] });
    await expect(personRecord(outsider.ctx, { personId: person.id })).rejects.toMatchObject({ code: 'no_access' });
    await expect(personRecord(t.ctx, { personId: '01900000-0000-7000-8000-000000000000' as Id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('access cases', () => {
  /** A Person, and viewers: outside the population, without `personal_identity`, and with everything. */
  async function arrange() {
    const t = await specialist();
    await makeTaxIdUnique(t);
    const person = await createPerson(t.ctx, { civilIdentity: rafaela, identifiers: [taxId('246810121')] });
    const [entity] = await testLegalEntities(t, 1);
    const outsider = await t.asUser({ id: 'outsider' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(t, outsider, { capabilities: PEOPLE, legalEntityIds: [entity!] });
    const noIdentity = await t.asUser({ id: 'no-identity' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, noIdentity, { capabilities: ['huvela.people.view'], dataClasses: ['directory', 'employment'] });
    const reader = await t.asUser({ id: 'reader' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, reader, { capabilities: ['huvela.people.view'], dataClasses: ['directory', 'personal_identity'] });
    return { t, person, outsider, noIdentity, reader };
  }

  /** Makes the Person a worker in the people port, so their linked user is not confined as a pre-hire (ADR 0081). */
  const employed = async (t: TestContext, personId: Id) => {
    const [employer] = await testLegalEntities(t, 1);
    t.people.addRelationship({ personId, legalEntityId: employer!, start: day('2020-01-02') });
  };

  const logsOf = (t: TestContext, actorId: string) => t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, actorId)));

  it('a Person outside the population is not found by list, picker or exact lookup, nor written', async () => {
    const { person, outsider } = await arrange();
    expect((await listPeople(outsider.ctx, { text: 'rafaela' })).items).toEqual([]);
    expect((await listPeople(outsider.ctx, {})).total).toBe(0);
    expect(await personsPeoplePort.search(outsider.ctx, { text: 'rafaela', on: day('2026-11-14') })).toEqual([]);
    expect(await findPersonByIdentifier(outsider.ctx, taxId('246810121'))).toBeNull();
    await expect(identifiersOf(outsider.ctx, { personId: person.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(addIdentifier(outsider.ctx, { personId: person.id, scheme: 'passport', issuingCountry: 'PT', value: 'X1' })).rejects.toMatchObject({ code: 'no_access' });
  });

  it('a conflict does not name a Person the viewer does not reach', async () => {
    const { t, person } = await arrange();
    const other = await createPerson(t.ctx, { civilIdentity: helena });
    const manager = await t.asUser({ id: 'writer' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(t, manager, { capabilities: ['huvela.people.manage'] });
    const error = await addIdentifier(manager.ctx, { personId: other.id, ...taxId('246810121') }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.identity_persons.errors.identifier_conflict', details: { conflict: null } });
    expect(JSON.stringify(error)).not.toContain(person.id);
  });

  it('a viewer without personal_identity gets the record without identifier values or the civil identity', async () => {
    const { person, noIdentity } = await arrange();
    const identifiers = await identifiersOf(noIdentity.ctx, { personId: person.id });
    expect(identifiers.hidden).toEqual(['value']);
    expect(identifiers.items).toHaveLength(1);
    expect(identifiers.items[0]).not.toHaveProperty('value');
    expect(JSON.stringify(identifiers)).not.toContain('246810121');
    const civil = await civilIdentity(noIdentity.ctx, { personId: person.id });
    expect(civil.current).toMatchObject({ formalName: 'Rafaela Moreira Lins' });
    expect(civil.current).not.toHaveProperty('legalName');
    expect(await findPersonByIdentifier(noIdentity.ctx, taxId('246810121'))).toBeNull();
    expect(await displayNames(noIdentity.ctx, { personIds: [person.id], purpose: 'legal' })).toEqual(new Map());
  });

  it('an exact identifier lookup writes one access-log entry with its reason', async () => {
    const { t, person, reader } = await arrange();
    expect(await findPersonByIdentifier(reader.ctx, { ...taxId('246810121'), reason: 'Checking a payslip' })).toMatchObject({ personId: person.id });
    const logs = await logsOf(t, 'reader');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ dataClass: 'personal_identity', reason: 'Checking a payslip', access: 'read' });
  });

  it('a legal name of someone else writes one access-log entry; one\'s own does not', async () => {
    const { t, person, reader } = await arrange();
    expect((await displayNames(reader.ctx, { personIds: [person.id], purpose: 'legal' })).get(person.id)).toBe('Rafael Moreira Lins');
    expect(await logsOf(t, 'reader')).toMatchObject([{ dataClass: 'personal_identity', reason: 'legal_name' }]);
    const self = await t.asUser({ id: 'self' }, { permissions: ['huvela.people.view'] });
    t.people.addPerson({ personId: person.id, name: 'Rafaela Moreira Lins' });
    await employed(t, person.id);
    await linkFor(t, self, person.id);
    expect((await displayNames(self.ctx, { personIds: [person.id], purpose: 'legal' })).get(person.id)).toBe('Rafael Moreira Lins');
    expect(await logsOf(t, 'self')).toEqual([]);
  });

  it('nobody writes about themself through a Grant', async () => {
    const { t, person } = await arrange();
    const self = await t.asUser({ id: 'self-writer' }, { permissions: ['huvela.people.manage', 'huvela.people.view'] });
    await grantFor(t, self, { capabilities: PEOPLE });
    t.people.addPerson({ personId: person.id, name: 'Rafaela Moreira Lins' });
    await employed(t, person.id);
    await linkFor(t, self, person.id);
    await expect(addIdentifier(self.ctx, { personId: person.id, scheme: 'passport', issuingCountry: 'PT', value: 'Z9' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
  });
});

describe('the Processing Registry', () => {
  it('declares civil identity and identifiers with export and erase handlers', async () => {
    const t = await specialist();
    const person = await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('31415')] });
    expect(privacy.map(item => [item.activity, item.legalBasis, item.retention, typeof item.export, typeof item.erase])).toEqual([
      ['people.civil_identity', 'contract', 'labour.records', 'function', 'function'],
      ['people.identifiers', 'legal_obligation', 'labour.records', 'function', 'function'],
    ]);
    const exportOf = defineQuery('test.exportPerson', async (ctx, input: { index: 0 | 1 }) => privacy[input.index].export(ctx, person.id));
    expect(await exportOf(t.ctx, { index: 1 })).toMatchObject([{ scheme: 'tax_id', value: '31415' }]);
    expect(await exportOf(t.ctx, { index: 0 })).toMatchObject([{ legalName: 'Helena Vasconcelos Prado' }]);
  });
});

describe('the demo', () => {
  it('creates every Person of the cast with the story\'s ids, identifiers and Person Codes', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } }] });
    await grantFor(t, t, { capabilities: PEOPLE });
    const list = await listPeople(t.ctx, { pageSize: 100 });
    expect(list.total).toBe(story.persons.length);
    expect(list.items.every(item => item.personCode?.startsWith('P'))).toBe(true);
    const social = list.items.find(item => item.displayName === 'Rafaela Moreira Lins');
    expect(social).toBeDefined();
    const kelly = list.items.find(item => item.formalName === 'Kelly Cristina Batalha')!;
    const { candidates } = await findDuplicateCandidates(t.ctx, { personId: kelly.id });
    expect(candidates.map(candidate => candidate.everydayName)).toContain('Kelly Batalha');
    const identifiers = await t.db.select().from(peoplePersonIdentifier).where(eq(peoplePersonIdentifier.organizationId, t.organization.id));
    expect(identifiers.length).toBeGreaterThanOrEqual(story.persons.length);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons',
  route: listRoute,
  arrange: async (t) => {
    await createPerson(t.ctx, { civilIdentity: helena });
    return { method: 'GET', query: {} };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [], total: 0 }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/persons',
  route: createRoute,
  arrange: async () => ({ method: 'POST', body: { civilIdentity: { legalName: 'Ana Souza' } } }),
  // The other Organization holds the Permission but no Grant there: nothing is created.
  anotherOrganization: response => expect(response).toMatchObject({ status: 403, body: { code: 'no_access' } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]',
  route: recordRoute,
  arrange: async (t) => {
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    return { method: 'GET', params: { personId: person.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/identifiers',
  route: identifiersRoute,
  arrange: async (t) => {
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    return { method: 'GET', params: { personId: person.id } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/persons/[personId]/identifiers',
  route: addIdentifierRoute,
  arrange: async (t) => {
    const person = await createPerson(t.ctx, { civilIdentity: helena });
    return { method: 'POST', params: { personId: person.id }, body: { scheme: 'passport', issuingCountry: 'PT', value: 'AB1' } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/lookup',
  route: lookupRoute,
  arrange: async (t) => {
    await createPerson(t.ctx, { civilIdentity: helena, identifiers: [taxId('111')] });
    return { method: 'POST', body: taxId('111') };
  },
  anotherOrganization: response => expect(response.body).toBeNull(),
});
