/**
 * Operation group `identity/lifecycle` of the `people` area through the area's entry point: the
 * reviewed merge of two Persons (every reference moves to the survivor, both histories kept, the
 * absorbed id a tombstone, refusals, no inverse, immutability), the retention transitions after the
 * last relationship ends (on their dates, read and recorded alike), the retained-record read with
 * its Permission and reason, a Legal Hold that stops disposal, reactivation on rehire, the Access
 * tab, typed errors, audit events, and the Processing Registry's rules for this spec.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as people from '../../../server/areas/people';
import {
  ACCESS_TAB, cancelRelationship, deleteDraftRelationship, changePeopleSetting, confirmRelationship, createPerson, dependantsOf, draftRelationship, draftSuccessor, listPeople, mergedInto,
  mergePersons, mergePreview, peoplePortAdapter, peopleSettings, personAccess, personRecord, recordStage, requestTermination, retainedRecord, saveDependant,
  addIdentifier, chainOf,
} from '../../../server/areas/people';
import { privacy as peoplePrivacy } from '../../../server/areas/people/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { peopleMerge } from '../../../server/areas/people/identity/lifecycle/schema';
import { peoplePerson } from '../../../server/areas/people/identity/persons/schema';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { careerProfile, careerProfileRevision } from '../../../server/db/schema';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { personUserLink } from '../../../server/kernel/access/schema';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { accessLog } from '../../../server/kernel/audit/schema';
import { documentsOf, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerDataset } from '../../../server/kernel/country';
import { contentHash, defineStatutoryDataset } from '../../../server/kernel/country/ports';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { liftHold, placeHold, proposeDisposal, registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { RETENTION_MINIMA_DATASET } from '../../../server/kernel/privacy/ports';
import { generic } from '../../../server/packs/generic';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, type ManualClock, manualClock } from '../../../server/kernel/time';
import mergeRoute from '../../../server/api/huvela/ui/people/merges.post';
import previewRoute from '../../../server/api/huvela/ui/people/merge-preview.get';
import accessRoute from '../../../server/api/huvela/ui/people/persons/[personId]/access.get';
import retainedRoute from '../../../server/api/huvela/ui/people/persons/[personId]/retained.post';
import deleteDraftRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/delete-draft.post';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, seen,
  testLegalEntities,
} from '../../support';
import { placementFacts } from './placement';

// Exercise People lifecycle after the end, independently of the Journeys guard.
vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));
vi.mock('../../../server/packs/generic/privacy', () => ({ genericPrivacyDatasets: [] }));

const day = (text: string) => LocalDate.parse(text);
const HR = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage',
  'huvela.people.merge', 'huvela.people.retained_read',
];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);

const undo: (() => void)[] = [];
beforeAll(() => {
  undo.push(registerProcessingDeclarations([
    ...documentsPrivacy.map(declaration => ({ module: 'documents', declaration })),
    ...peoplePrivacy.map(declaration => ({ module: 'people', declaration })),
  ] as never));
  return () => {
    while (undo.length > 0) undo.pop()!();
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

const upload = (name: string) => ({ name, content: Buffer.from(`%PDF-1.4\n% ${name}\n%%EOF\n`).toString('base64') });

async function person(t: TestContext, name = 'Kelly'): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Batalha ${names}`, givenNames: name, familyNames: `Batalha ${names}`, birthDate: day('1994-03-12') } })).id;
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; personId?: Id; start?: string }): Promise<Hired> {
  const personId = input.personId ?? await person(t);
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: 'employee',
    start: day(input.start ?? '2024-01-02'),
    contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
    facts: await placementFacts(t, input.legalEntityId),
  });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: Id[] | null = null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant of an HR profile', reason: 'Test' });
}

interface World {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly first: Id;
  readonly second: Id;
  readonly approver: TestContext;
}

/** HR (the test user, with the merge capability), an HR approver over the first Legal Entity, and a second Legal Entity. */
async function world(): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const holder = await hire(t, { legalEntityId: first! });
  const approver = await t.asUser({ id: 'hr-approver', name: 'HR Approver' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, holder.personId);
  await grantProfile(t, approver, 'hr_generalist', [first!]);
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, clock, first: first!, second: second!, approver };
}

/** Requests a termination with the last day given and has it approved. */
async function terminate(w: World, hired: Hired, lastDay: string): Promise<void> {
  const chain = await chainOf(w.t.ctx, { personId: hired.personId });
  const chapter = chain.chapters.find(item => item.relationshipId === hired.id)!;
  const view = await requestTermination(w.t.ctx, { relationshipId: hired.id, lastDay: day(lastDay), reasonCode: 'resignation' }, { expectedVersion: chapter.version });
  const state = await caseState(w.approver.ctx, { caseId: view.approvalCaseId! });
  await decideCase(w.approver.ctx, { caseId: view.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version });
  // The end's reactions (the term watch, the record's transitions) run from the outbox.
  expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

const retention = defineQuery('test.lifecycleRetention', async (ctx, input: { activity: string; legalEntityId: Id; personId: Id }) => retentionStateOf(ctx, input));
const stateOf = async (t: TestContext, activity: string, legalEntityId: Id, personId: Id) => (await retention(t.ctx, { activity, legalEntityId, personId })).state;
const versionOf = async (t: TestContext, personId: Id) => (await t.db.select({ version: peoplePerson.version }).from(peoplePerson).where(eq(peoplePerson.id, personId)))[0]!.version;
const listed = async (t: TestContext, personId: Id) => (await listPeople(t.ctx, { pageSize: 100 })).items.some(item => item.id === personId);

/** Makes the generic pack's free-text tax id primary and unique for the Organization. */
async function uniqueTaxId(t: TestContext): Promise<void> {
  const [current] = (await peopleSettings(t.ctx, {})).filter(item => item.key === 'identity-persons.primary_scheme');
  await changePeopleSetting(t.ctx, { key: 'identity-persons.primary_scheme', value: 'tax_id' }, { expectedVersion: current!.version });
}

describe('merging two Persons', () => {
  it('moves a Career Profile, keeps its revision, and rolls back on a conflicting profile', async () => {
    const w = await world();
    const survivor = await hire(w.t, { legalEntityId: w.first });
    const absorbed = await hire(w.t, { legalEntityId: w.second });
    const organizationId = w.t.organization.id;
    const content = { aspiration: null, interests: [], mobility: null, sharing: { hr: {}, manager: {} } };
    const profileFor = (p: Hired) => ({ organizationId, personId: p.personId, relationshipId: p.id, legalEntityId: p.legalEntityId, content });
    const [original, conflict] = await w.t.db.insert(careerProfile).values([profileFor(absorbed), profileFor(survivor)]).returning();
    const [revision] = await w.t.db.insert(careerProfileRevision).values({ organizationId, profileId: original!.id, personId: absorbed.personId, version: 1, content }).returning();
    const merge = () => mergePersons(w.t.ctx, { survivorId: survivor.personId, absorbedId: absorbed.personId, reason: 'Duplicate' });

    await expect(merge()).rejects.toMatchObject({
      code: 'domain_rule_violated', details: { rule: 'merge_reference_conflict', module: 'career' },
    });
    await expect(mergedInto(w.t.ctx, { personId: absorbed.personId })).resolves.toEqual({ personId: absorbed.personId, merged: false });
    await w.t.db.delete(careerProfile).where(eq(careerProfile.id, conflict!.id));
    await merge();

    const [profile] = await w.t.db.select().from(careerProfile).where(eq(careerProfile.id, original!.id));
    const [kept] = await w.t.db.select().from(careerProfileRevision).where(eq(careerProfileRevision.id, revision!.id));
    expect(profile).toMatchObject({ personId: survivor.personId, relationshipId: absorbed.id });
    expect(kept?.personId).toBe(absorbed.personId);
  });

  it('moves every reference to the survivor, keeps both histories and leaves the absorbed id a tombstone', async () => {
    const w = await world();
    const survivor = await hire(w.t, { legalEntityId: w.first, start: '2021-03-01' });
    const absorbed = await hire(w.t, { legalEntityId: w.second, start: '2025-02-03' });
    await uniqueTaxId(w.t);
    await addIdentifier(w.t.ctx, { personId: survivor.personId, scheme: 'tax_id', issuingCountry: 'PT', value: '245123987' });
    await addIdentifier(w.t.ctx, { personId: survivor.personId, scheme: 'passport', issuingCountry: 'PT', value: 'CB998877' });
    await addIdentifier(w.t.ctx, { personId: absorbed.personId, scheme: 'passport', issuingCountry: 'PT', value: 'CB998877' });
    await addIdentifier(w.t.ctx, { personId: absorbed.personId, scheme: 'social_security', issuingCountry: 'PT', value: '12345678901' });
    await saveDependant(w.t.ctx, { personId: absorbed.personId, name: 'Davi Batalha', birthDate: day('2016-02-10'), relation: 'child' });
    const contract = await storeDocument(w.t.ctx, { type: 'other', relationshipId: absorbed.id, dataClass: 'employment', title: 'Contrato', file: upload('contrato.pdf') });
    const user = await w.t.asUser({ id: 'kelly' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, user, absorbed.personId);

    const preview = await mergePreview(w.t.ctx, { survivorId: survivor.personId, absorbedId: absorbed.personId });
    expect(preview.refusals).toEqual([]);
    expect(preview.moves).toMatchObject({ relationships: 1, identifiers: 1, modules: expect.arrayContaining(['people', 'access', 'documents', 'approvals', 'privacy']) });
    expect(preview.absorbed).toMatchObject({ linked: true, schemes: [{ scheme: 'passport', match: 'same' }, { scheme: 'social_security', match: 'only_here' }] });
    expect(preview.survivor).toMatchObject({ linked: false, schemes: [{ scheme: 'passport', match: 'same' }, { scheme: 'tax_id', match: 'only_here' }] });
    // Only what is needed to compare: no identifier value.
    expect(JSON.stringify(preview)).not.toMatch(/245123987|CB998877|12345678901/);

    const version = await versionOf(w.t, absorbed.personId);
    await expect(mergePersons(w.t.ctx, { survivorId: survivor.personId, absorbedId: absorbed.personId, reason: 'Duplicate' }, { expectedVersion: version + 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const merged = await expectAuditEvent(w.t, { action: 'people.person.merged', subject: { kind: 'people_merge' } }, () =>
      mergePersons(w.t.ctx, { survivorId: survivor.personId, absorbedId: absorbed.personId, reason: 'Registo duplicado da mesma pessoa' }, { expectedVersion: version }));
    expect(merged).toMatchObject({ survivorId: survivor.personId, absorbedId: absorbed.personId, repointed: expect.arrayContaining(['people', 'access', 'documents']) });

    const relationships = await w.t.db.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
      .where(eq(peopleRelationship.organizationId, w.t.organization.id));
    expect(relationships.filter(row => row.personId === absorbed.personId)).toEqual([]);
    expect(relationships.find(row => row.id === absorbed.id)?.personId).toBe(survivor.personId);
    expect((await documentsOf(w.t.ctx, { personId: survivor.personId })).map(item => item.id)).toContain(contract.id);
    expect((await dependantsOf(w.t.ctx, { personId: survivor.personId })).items.map(item => item.name)).toEqual(['Davi Batalha']);
    const [link] = await w.t.db.select().from(personUserLink).where(eq(personUserLink.hostUserId, 'kelly'));
    expect(link?.personId).toBe(survivor.personId);
    // The duplicate passport stays on the tombstone as its history; the rest moves.
    expect((await people.identifiersOf(w.t.ctx, { personId: survivor.personId })).items.map(item => item.scheme).sort()).toEqual(['passport', 'social_security', 'tax_id']);

    // The absorbed id resolves to its tombstone, which points at the survivor.
    expect(await mergedInto(w.t.ctx, { personId: absorbed.personId })).toEqual({ personId: survivor.personId, merged: true });
    const [tombstone] = await w.t.db.select().from(peoplePerson).where(eq(peoplePerson.id, absorbed.personId));
    expect(tombstone?.mergedIntoId).toBe(survivor.personId);
    expect((await personRecord(w.t.ctx, { personId: absorbed.personId })).person.mergedIntoId).toBe(survivor.personId);
    expect((await chainOf(w.t.ctx, { personId: survivor.personId })).chapters.map(item => item.relationshipId).sort()).toEqual([survivor.id, absorbed.id].sort());

    const [event] = await w.t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'people.person.merged.v1')));
    expect(event?.data).toEqual({ mergeId: merged.mergeId, survivorId: survivor.personId, absorbedId: absorbed.personId });
    expect((await auditEventsOf(w.t)).some(item => item.action === 'people.person.absorbed')).toBe(true);

    // No command undoes it, and the database refuses to change the record.
    expect(Object.keys(people).filter(name => /unmerge|undoMerge|splitPerson/i.test(name))).toEqual([]);
    await expect(mergePersons(w.t.ctx, { survivorId: absorbed.personId, absorbedId: survivor.personId, reason: 'Back' })).rejects.toMatchObject({ details: { rule: 'already_merged' } });
    await expectImmutable(w.t, peopleMerge);
    await expect(w.t.db.execute(sql`update "huvela"."people_merge" set "reason" = 'changed' where "id" = ${merged.mergeId}`)).rejects.toThrow();
    await expect(w.t.db.execute(sql`delete from "huvela"."people_merge" where "id" = ${merged.mergeId}`)).rejects.toThrow();
  });

  it('refuses conflicting unique identifiers, two Host User links, a Person with itself and a missing reason, with typed errors', async () => {
    const w = await world();
    const a = await hire(w.t, { legalEntityId: w.first });
    const b = await hire(w.t, { legalEntityId: w.first });
    await uniqueTaxId(w.t);
    await addIdentifier(w.t.ctx, { personId: a.personId, scheme: 'tax_id', issuingCountry: 'PT', value: '245123987' });
    await addIdentifier(w.t.ctx, { personId: b.personId, scheme: 'tax_id', issuingCountry: 'PT', value: '199887766' });
    const input = { survivorId: a.personId, absorbedId: b.personId, reason: 'Duplicate' };
    expect((await mergePreview(w.t.ctx, input)).refusals).toEqual([{ rule: 'identifier_conflict', schemes: ['tax_id:PT'] }]);
    const conflict = await mergePersons(w.t.ctx, input).catch((error: unknown) => error);
    expect(conflict).toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.identity_lifecycle.errors.identifier_conflict', details: { rule: 'identifier_conflict' } });
    expect(JSON.stringify(conflict)).not.toContain('199887766');

    const c = await person(w.t);
    const d = await person(w.t);
    await linkFor(w.t, await w.t.asUser({ id: 'c-user' }), c);
    await linkFor(w.t, await w.t.asUser({ id: 'd-user' }), d);
    await expect(mergePersons(w.t.ctx, { survivorId: c, absorbedId: d, reason: 'Duplicate' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'both_linked' } });
    await expect(mergePersons(w.t.ctx, { survivorId: c, absorbedId: c, reason: 'Duplicate' })).rejects.toMatchObject({ details: { rule: 'same_person' } });
    await expect(mergePersons(w.t.ctx, { survivorId: a.personId, absorbedId: c, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    expect(await w.t.db.select().from(peopleMerge).where(eq(peopleMerge.organizationId, w.t.organization.id))).toEqual([]);
  });

  it('shows neither side to a viewer whose Grant misses one of their relationships', async () => {
    const w = await world();
    const a = await hire(w.t, { legalEntityId: w.first });
    const b = await hire(w.t, { legalEntityId: w.second });
    const partial = await w.t.asUser({ id: 'hr-first-only' }, { permissions: 'all' });
    await grantFor(w.t, partial, { capabilities: HR, legalEntityIds: [w.first] });
    await expect(mergePreview(partial.ctx, { survivorId: a.personId, absorbedId: b.personId })).rejects.toMatchObject({ code: 'no_access' });
    await expect(mergePersons(partial.ctx, { survivorId: a.personId, absorbedId: b.personId, reason: 'Duplicate' })).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('the record after the last relationship ends', () => {
  it('moves the record through its transitions on their dates, and a rehire reactivates it', async () => {
    const w = await world();
    const hired = await hire(w.t, { legalEntityId: w.first, start: '2022-02-01' });
    await terminate(w, hired, '2026-10-31');
    await drainOutbox(w.t.ctx);

    // The day after the last day: the profile leaves ordinary use, the personnel record stays for the window.
    expect(await recordStage(w.t.ctx, { personId: hired.personId })).toMatchObject({ stage: 'ended', lastDay: '2026-10-31', restrictedFrom: '2027-04-30', windowDays: 180 });
    expect(await stateOf(w.t, 'people.profile', w.first, hired.personId)).toBe('retained_restricted');
    expect(await stateOf(w.t, 'people.emergency_contacts', w.first, hired.personId)).toBe('retained_restricted');
    expect(await stateOf(w.t, 'people.personnel_record', w.first, hired.personId)).toBe('active');
    expect(await stateOf(w.t, 'people.contact_address', w.first, hired.personId)).toBe('active');
    expect(await listed(w.t, hired.personId)).toBe(true);
    expect((await personRecord(w.t.ctx, { personId: hired.personId })).tabs).toContain(ACCESS_TAB);

    // After the window: restricted at read time, and recorded by the due work.
    w.clock.advance(Duration.hours(24 * 170));
    await expect(recordStage(w.t.ctx, { personId: hired.personId })).rejects.toMatchObject({ code: 'no_access' });
    expect(await listed(w.t, hired.personId)).toBe(false);
    await expect(personRecord(w.t.ctx, { personId: hired.personId })).rejects.toMatchObject({ code: 'no_access' });
    await runDue(w.t.ctx);
    for (const activity of ['people.personnel_record', 'people.civil_identity', 'people.identifiers', 'people.contact_address', 'people.dependants']) {
      expect(await stateOf(w.t, activity, w.first, hired.personId), activity).toBe('retained_restricted');
    }

    // A rehire reactivates the retained Person.
    const successor = await draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: hired.id,
      successionKind: 'rehire',
      legalEntityId: w.first,
      kind: 'employee',
      start: day('2027-06-01'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
      facts: await placementFacts(w.t, w.first),
    });
    await confirmRelationship(w.t.ctx, { relationshipId: successor.relationship.id }, { expectedVersion: successor.relationship.version });
    expect((await recordStage(w.t.ctx, { personId: hired.personId })).stage).toBe('active');
    for (const activity of ['people.personnel_record', 'people.profile', 'people.contact_address']) {
      expect(await stateOf(w.t, activity, w.first, hired.personId), activity).toBe('active');
    }
    expect(await listed(w.t, hired.personId)).toBe(true);
  });

  it('reads a restricted record only with the Permission and a reason, and logs it', async () => {
    const w = await world();
    const hired = await hire(w.t, { legalEntityId: w.first, start: '2020-02-01' });
    await terminate(w, hired, '2026-03-31');
    // Past its window at once: out of the Person reach, so the stage itself is not shown to ordinary reads.
    await expect(recordStage(w.t.ctx, { personId: hired.personId })).rejects.toMatchObject({ code: 'no_access' });
    expect(await stateOf(w.t, 'people.personnel_record', w.first, hired.personId)).toBe('retained_restricted');

    const reader = await w.t.asUser({ id: 'privacy-officer', name: 'Privacy Officer' }, { permissions: ['huvela.people.retained_read', 'huvela.people.view'] });
    await grantFor(w.t, reader, { capabilities: ['huvela.people.view', 'huvela.people.retained_read'], legalEntityIds: [w.first] });
    const without = await reader.request(retainedRoute, { method: 'POST', params: { personId: hired.personId }, body: {} });
    expect(without).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
    const read = await reader.request<{ person: { id: string }; relationships: { id: string }[] }>(retainedRoute, { method: 'POST', params: { personId: hired.personId }, body: { reason: 'Pedido de ex-colaborador sobre a rescisão' } });
    expect(read.status).toBe(200);
    expect(read.body.relationships.map(item => item.id)).toEqual([hired.id]);
    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.reason, 'Pedido de ex-colaborador sobre a rescisão')));
    expect(logged.length).toBeGreaterThan(0);

    const noPermission = await w.t.asUser({ id: 'no-retained' }, { permissions: ['huvela.people.view'] });
    expect((await noPermission.request(retainedRoute, { method: 'POST', params: { personId: hired.personId }, body: { reason: 'Curiosidade' } })).status).toBe(403);
    // A record in ordinary use is read through the Person Record, never here.
    const active = await hire(w.t, { legalEntityId: w.first });
    await expect(retainedRecord(w.t.ctx, { personId: active.personId, reason: 'Test' })).rejects.toMatchObject({ details: { rule: 'record_in_use' } });
  });

  it('restricts a cancelled pre-hire at cancellation', async () => {
    const w = await world();
    const personId = await person(w.t);
    const drafted = await draftRelationship(w.t.ctx, {
      personId,
      legalEntityId: w.first,
      kind: 'employee',
      start: day('2026-12-10'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
      facts: await placementFacts(w.t, w.first),
    });
    await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    await cancelRelationship(w.t.ctx, { relationshipId: drafted.relationship.id, reason: 'Não se apresentou' }, { expectedVersion: drafted.relationship.version + 1 });
    expect((await recordStage(w.t.ctx, { personId }).catch(() => null))).toBeNull();
    for (const activity of ['people.personnel_record', 'people.civil_identity', 'people.profile']) expect(await stateOf(w.t, activity, w.first, personId), activity).toBe('retained_restricted');
  });

  it('proposes a restricted record for disposal at the end of its retention, unless a Legal Hold keeps it', async () => {
    const w = await world();
    // The generic pack lists no minimum, so its records are kept without end: give it a fictional one.
    const minima = { 'labour.records': { months: 6, countedFrom: 'the end of the relationship', source: 'Fictional rule for the test', awaitingValidation: false } };
    const unregister = registerDataset(defineStatutoryDataset(generic, {
      key: RETENTION_MINIMA_DATASET,
      labelKey: 'huvela.privacy.datasets.retention_minima',
      versions: [{ version: '2020.1', validFrom: '2020-01-01', validTo: null, publishedAt: '2019-12-01', coverageUntil: '2030-12-31', sources: [{ title: 'Fictional rule for the test' }], hash: contentHash(minima), content: minima }],
    }));
    undo.push(unregister);
    const hired = await hire(w.t, { legalEntityId: w.first, start: '2020-02-01' });
    await terminate(w, hired, '2026-03-31');
    expect(await stateOf(w.t, 'people.personnel_record', w.first, hired.personId)).toBe('retained_restricted');
    const hold = await placeHold(w.t.ctx, { scope: { personId: hired.personId }, reason: 'Reclamação trabalhista 0001234' });
    const held = await proposeDisposal(w.t.ctx, {});
    expect(JSON.stringify(held ?? {})).not.toContain(hired.personId);
    await liftHold(w.t.ctx, { id: hold.id, reason: 'Acordo homologado' }, { expectedVersion: hold.version });
    const batch = await proposeDisposal(w.t.ctx, {});
    expect(batch?.items.some(item => item.personId === hired.personId && item.activity === 'people.personnel_record')).toBe(true);
  });

  it('keeps the window an Organization setting', async () => {
    const w = await world();
    const hired = await hire(w.t, { legalEntityId: w.first, start: '2022-02-01' });
    await terminate(w, hired, '2026-10-31');
    const [window] = (await peopleSettings(w.t.ctx, {})).filter(item => item.key === 'identity-lifecycle.operational_window_days');
    expect(window).toMatchObject({ value: 180, version: 0 });
    await expect(changePeopleSetting(w.t.ctx, { key: 'identity-lifecycle.operational_window_days', value: 5 }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'invalid_input' });
    await changePeopleSetting(w.t.ctx, { key: 'identity-lifecycle.operational_window_days', value: 30 }, { expectedVersion: 0 });
    w.clock.advance(Duration.hours(24 * 20));
    await expect(recordStage(w.t.ctx, { personId: hired.personId })).rejects.toMatchObject({ code: 'no_access' });
    expect((await retainedRecord(w.t.ctx, { personId: hired.personId, reason: 'Conferência' })).stage.stage).toBe('restricted');
    expect(await listed(w.t, hired.personId)).toBe(false);
  });
});

describe('the Access tab', () => {
  it('lists who reaches the Person today: themself, the Grants over their relationships', async () => {
    const w = await world();
    const hired = await hire(w.t, { legalEntityId: w.first });
    await linkFor(w.t, await w.t.asUser({ id: 'self' }), hired.personId);
    const view = await personAccess(w.t.ctx, { personId: hired.personId });
    expect(view).toMatchObject({ personId: hired.personId, self: true, stage: { stage: 'active' } });
    expect(view.grants.length).toBeGreaterThanOrEqual(2);
    expect(view.grants.some(grant => grant.profileLabelKey !== null || grant.profileName !== null)).toBe(true);
    expect(view.managers).toHaveLength(1);
  });
});

describe('deleting a draft never submitted', () => {
  async function drafted(w: World) {
    const personId = await person(w.t);
    const result = await draftRelationship(w.t.ctx, {
      personId,
      legalEntityId: w.first,
      kind: 'employee',
      start: day('2026-12-10'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
      facts: await placementFacts(w.t, w.first),
    });
    return { personId, relationship: result.relationship };
  }

  it('deletes it within 30 days with a reason, keeps the Person and records an audit event', async () => {
    const w = await world();
    const { personId, relationship } = await drafted(w);
    await expect(deleteDraftRelationship(w.t.ctx, { relationshipId: relationship.id, reason: ' ' }, { expectedVersion: relationship.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'deletion_reason_required' } });
    await expectAuditEvent(w.t, { action: 'people.relationship.draft_deleted', subject: { id: relationship.id } }, () =>
      deleteDraftRelationship(w.t.ctx, { relationshipId: relationship.id, reason: 'Rascunho criado por engano' }, { expectedVersion: relationship.version }));
    expect(await w.t.db.select({ id: peopleRelationship.id }).from(peopleRelationship).where(eq(peopleRelationship.id, relationship.id))).toEqual([]);
    expect(await w.t.db.select({ id: peoplePerson.id }).from(peoplePerson).where(eq(peoplePerson.id, personId))).toHaveLength(1);
  });

  it('refuses a draft older than 30 days and a confirmed relationship', async () => {
    const w = await world();
    const old = await drafted(w);
    // The row's creation instant is the database's clock, not the test's: backdate it.
    await w.t.db.update(peopleRelationship).set({ createdAt: Instant.minus(w.clock.now(), Duration.hours(24 * 31)) }).where(eq(peopleRelationship.id, old.relationship.id));
    await expect(deleteDraftRelationship(w.t.ctx, { relationshipId: old.relationship.id, reason: 'Limpeza' }, { expectedVersion: old.relationship.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'draft_too_old' } });
    const hired = await hire(w.t, { legalEntityId: w.first });
    const [row] = await w.t.db.select({ version: peopleRelationship.version }).from(peopleRelationship).where(eq(peopleRelationship.id, hired.id));
    await expect(deleteDraftRelationship(w.t.ctx, { relationshipId: hired.id, reason: 'Limpeza' }, { expectedVersion: row!.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'not_a_draft' } });
  });
});

describe('the Processing Registry of the people and organisation spec', () => {
  it('declares the retention rules of the session log\'s table', () => {
    const rules = Object.fromEntries(peoplePrivacy.map(item => [item.activity, `${item.legalBasis} ${item.retention}`]));
    expect(rules).toMatchObject({
      'people.personnel_record': 'contract labour.records',
      'people.civil_identity': 'contract labour.records',
      'people.identifiers': 'legal_obligation labour.records',
      'people.contact_address': 'contract labour.records',
      'people.profile': 'legitimate_interest people.profile',
      'people.emergency_contacts': 'legitimate_interest people.emergency_contacts',
      'people.directory_publication': 'legitimate_interest labour.records',
      'people.statutory_declarations': expect.stringMatching(/ labour\.records$/),
      'people.quota_eligibility': expect.stringMatching(/ labour\.records$/),
      'people.self_identification': 'consent people.self_identification',
      'people.change_requests': 'contract labour.records',
      'people.merges': 'contract labour.records',
    });
    expect(rules['people.dependants']).toMatch(/^\S+ labour\.records$/);
  });
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/merges',
  route: mergeRoute,
  arrange: async (t) => {
    const a = await createPerson(t.ctx, { civilIdentity: { legalName: 'Ana Merge', givenNames: 'Ana', familyNames: 'Merge' } });
    const b = await createPerson(t.ctx, { civilIdentity: { legalName: 'Ana Merge Dup', givenNames: 'Ana', familyNames: 'Merge' } });
    return { method: 'POST', body: { survivorId: a.id, absorbedId: b.id, reason: 'Duplicate' } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/merge-preview',
  route: previewRoute,
  arrange: async (t) => {
    const a = await createPerson(t.ctx, { civilIdentity: { legalName: 'Bia Merge', givenNames: 'Bia', familyNames: 'Merge' } });
    const b = await createPerson(t.ctx, { civilIdentity: { legalName: 'Bia Merge Dup', givenNames: 'Bia', familyNames: 'Merge' } });
    return { method: 'GET', query: { survivorId: a.id, absorbedId: b.id } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/access',
  route: accessRoute,
  arrange: async (t) => {
    const a = await createPerson(t.ctx, { civilIdentity: { legalName: 'Caio Access', givenNames: 'Caio', familyNames: 'Access' } });
    return { method: 'GET', params: { personId: a.id } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/relationships/[relationshipId]/delete-draft',
  route: deleteDraftRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const a = await createPerson(t.ctx, { civilIdentity: { legalName: 'Dora Draft', givenNames: 'Dora', familyNames: 'Draft' } });
    const drafted = await draftRelationship(t.ctx, {
      personId: a.id,
      legalEntityId: legalEntityId!,
      kind: 'employee',
      start: day('2026-12-10'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
      facts: await placementFacts(t, legalEntityId!),
    });
    return { method: 'POST', params: { relationshipId: drafted.relationship.id }, body: { reason: 'Engano' }, headers: { 'if-match': `"${drafted.relationship.version}"` } };
  },
});
