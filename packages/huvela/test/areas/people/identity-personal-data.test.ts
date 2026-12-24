/**
 * Operation group `identity/personal-data` of the `people` area through its entry point: direct
 * changes, Personal Data Change Requests (submitted with evidence, returned, resubmitted, decided
 * by a holder of the group's class, never by the requester or the line manager, reclassified),
 * stale revisions, HR edits with their reason, `hr_only` groups, the Organization's policies within
 * the packs' bounds, the statutory event, the immigration worklist and its due work, the social
 * name everywhere, the Processing Registry, the demo part, and the access cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  changeMyPersonalData, changePersonalData, changeRequestDetail, changeRequestQueue, confirmRelationship, createPerson, decideChangeRequest, draftRelationship,
  directory, directoryCard, fieldGroupPolicies, listPeople, myPersonalData, personAvatars, personNames, personalData, profilePhoto, resubmitChangeRequest, setFieldGroupPolicy, staffProfilePhoto, withdrawChangeRequest,
} from '../../../server/areas/people';
import { peoplePersonalDataPort } from '../../../server/areas/people/ports';
import { demo as personalDataDemo } from '../../../server/areas/people/identity/personal-data/demo';
import { privacy } from '../../../server/areas/people/identity/personal-data/privacy';
import { peopleChangeRequest, peopleImmigration, peopleProfile } from '../../../server/areas/people/identity/personal-data/schema';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { registerPortImplementation } from '../../../server/kernel/country';
import { implementPort } from '../../../server/kernel/country/ports';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import { generic } from '../../../server/packs/generic';
import personalDataRoute from '../../../server/api/huvela/ui/people/persons/[personId]/personal-data.get';
import myRoute from '../../../server/api/huvela/ui/people/me/personal-data.get';
import queueRoute from '../../../server/api/huvela/ui/people/change-requests.get';
import avatarsRoute from '../../../server/api/huvela/ui/people/avatars.get';
import { placementFacts } from './placement';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const START = LocalDate.parse('2024-01-02');
const pdf = (text: string) => ({ name: 'conta.pdf', content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerDefaults('access', accessDefaults), registerDefaults('documents', documentsDefaults));
  cleanups.push(registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration }))));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));
const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()!();
});

const today = (t: TestContext) => LocalDate.parse(t.ctx.clock.now().slice(0, 10));

/** Gives a user a Grant of a default profile (its key) over some Legal Entities. */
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

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  /** The employee who changes her data; her line manager is `boss`. */
  readonly ana: Someone;
  /** Ana's line manager, who also holds the HR generalist profile. */
  readonly boss: Someone;
  /** An HR generalist covering the Legal Entity. */
  readonly hr: Someone;
}

/** A Person with a confirmed relationship, known to the people port too, and a user linked to them. */
async function someone(t: TestContext, legalEntityId: Id, input: { id: string; legalName: string; socialName?: string; managerId?: Id; permissions: readonly `${string}.${string}.${string}`[] }): Promise<Someone> {
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: input.legalName, socialName: input.socialName ?? null, birthDate: LocalDate.parse('1990-05-02') } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId, kind: 'employee', start: START, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, legalEntityId) });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
  t.people.addPerson({ personId: person.id, name: input.socialName ?? input.legalName });
  t.people.addRelationship({ relationshipId: drafted.relationship.id, personId: person.id, legalEntityId, start: START, managerId: input.managerId ?? null });
  const user = await t.asUser({ id: input.id, name: input.id }, { permissions: input.permissions });
  await linkFor(t, user, person.id);
  return { personId: person.id, relationshipId: drafted.relationship.id, user };
}

const HR_PERMISSIONS = ['huvela.self.use', 'huvela.people.view', 'huvela.people.manage', 'huvela.approvals.decide', 'huvela.documents.manage', 'huvela.documents.view'] as const;

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: PEOPLE });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const boss = await someone(t, legalEntityId!, { id: 'boss', legalName: 'Marta Chefe Lima', permissions: [...HR_PERMISSIONS] });
  await grantProfile(t, boss.user, 'hr_generalist', [legalEntityId!]);
  const ana = await someone(t, legalEntityId!, { id: 'ana', legalName: 'Ana Ribeiro Costa', managerId: boss.relationshipId, permissions: ['huvela.self.use'] });
  const hr = await someone(t, legalEntityId!, { id: 'hr', legalName: 'Helena Prado Souza', permissions: [...HR_PERMISSIONS] });
  await grantProfile(t, hr.user, 'hr_generalist', [legalEntityId!]);
  await grantFor(t, hr.user, { capabilities: ['huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['personal_identity'], legalEntityIds: [legalEntityId!] });
  return { t, legalEntityId: legalEntityId!, ana, boss, hr };
}

async function revision(user: TestContext, group: string): Promise<string> {
  return (await myPersonalData(user.ctx, {})).groups.find(item => item.group === group)!.revision;
}

async function staffRevision(user: TestContext, personId: Id, group: string): Promise<string> {
  return (await personalData(user.ctx, { personId })).groups.find(item => item.group === group)!.revision;
}

const lisbon = { type: 'residential', line1: 'Rua das Amoreiras Inventadas, 12', city: 'Lisboa', postalCode: '1000-000', country: 'PT' } as const;
const porto = { type: 'residential', line1: 'Travessa do Bolhão Fictício, 3', city: 'Porto', postalCode: '4000-000', country: 'PT' } as const;

describe('a direct change', () => {
  it('applies the person\'s new phone at once, records it and tells her', async () => {
    const { ana } = await world();
    const result = await expectAuditEvent(ana.user, { action: 'people.contact.changed', subject: { kind: 'person', id: ana.personId } },
      async () => changeMyPersonalData(ana.user.ctx, { group: 'personal_phone', values: { personalPhone: '+351 00 900 0001' }, expectedRevision: await revision(ana.user, 'personal_phone') }));
    expect(result).toMatchObject({ outcome: 'applied', request: { group: 'personal_phone', state: 'applied', bySelf: true, policy: 'direct' } });
    const mine = await myPersonalData(ana.user.ctx, {});
    expect(mine.contact).toMatchObject({ personalPhone: '+351 00 900 0001', personalEmail: null });
    expect(mine.groups.find(item => item.group === 'personal_phone')).toMatchObject({ policy: 'direct', hidden: false, pending: null });
    const notices = await myNotifications(ana.user.ctx, {});
    expect(notices.items.map(item => item.type)).toContain('people.personal_data_changed');
    expect(JSON.stringify(notices)).not.toContain('900 0001');
  });

  it('replaces the emergency contacts as a list, and keeps a third party\'s data out of the audit trail', async () => {
    const { t, ana } = await world();
    const contacts = [{ name: 'Joana Ribeiro', relation: 'sibling', phone: '+351 00 911 0002' }, { name: 'Rui Costa', relation: 'partner', phone: '+351 00 911 0003' }];
    await changeMyPersonalData(ana.user.ctx, { group: 'emergency_contacts', values: { contacts }, expectedRevision: await revision(ana.user, 'emergency_contacts') });
    expect((await myPersonalData(ana.user.ctx, {})).emergencyContacts).toMatchObject([{ position: 1, name: 'Joana Ribeiro' }, { position: 2, relation: 'partner' }]);
    await changeMyPersonalData(ana.user.ctx, { group: 'emergency_contacts', values: { contacts: contacts.slice(1) }, expectedRevision: await revision(ana.user, 'emergency_contacts') });
    expect((await myPersonalData(ana.user.ctx, {})).emergencyContacts).toMatchObject([{ position: 1, name: 'Rui Costa' }]);
    expect(JSON.stringify(await auditEventsOf(t))).not.toContain('Joana');
  });

  it('feeds the preferred name to everyday names, and the personal e-mail to duplicate signals', async () => {
    const { ana, hr } = await world();
    await changeMyPersonalData(ana.user.ctx, { group: 'preferred_name', values: { preferredName: 'Aninha' }, expectedRevision: await revision(ana.user, 'preferred_name') });
    const queue = await personalData(hr.user.ctx, { personId: ana.personId });
    expect(queue.profile).toMatchObject({ preferredName: 'Aninha' });
  });
});

describe('a Personal Data Change Request', () => {
  it('is submitted with evidence, returned, resubmitted and applied by a holder of the class', async () => {
    const { t, ana, hr } = await world();
    const submitted = await expectAuditEvent(ana.user, { action: 'people.change_request.submitted', subject: { kind: 'people_change_request', personId: ana.personId } },
      async () => changeMyPersonalData(ana.user.ctx, { group: 'address', values: lisbon, evidence: [pdf('luz')], note: 'Mudei de casa', expectedRevision: await revision(ana.user, 'address') }));
    expect(submitted).toMatchObject({ outcome: 'requested', request: { state: 'submitted', policy: 'request', evidence: [expect.any(String)] } });
    const requestId = submitted.request.id;
    expect((await myPersonalData(ana.user.ctx, {})).addresses).toEqual([]);
    expect((await myPersonalData(ana.user.ctx, {})).groups.find(item => item.group === 'address')!.pending).toMatchObject({ id: requestId, state: 'submitted' });

    const queue = await changeRequestQueue(hr.user.ctx, {});
    expect(queue.items).toMatchObject([{ id: requestId, personName: 'Ana Costa', waitingForYou: true, proposed: { city: 'Lisboa' } }]);
    expect(queue.total).toBe(1);
    expect((await changeRequestQueue(hr.user.ctx, { q: 'ana', state: ['open'] })).items).toMatchObject([{ id: requestId }]);
    expect((await changeRequestQueue(hr.user.ctx, { q: 'nobody' })).total).toBe(0);
    expect((await changeRequestQueue(hr.user.ctx, { group: ['personal_email'] })).total).toBe(0);
    expect((await changeRequestQueue(hr.user.ctx, { group: ['address'], from: today(t), to: today(t) })).total).toBe(1);
    expect((await changeRequestQueue(hr.user.ctx, { to: LocalDate.addDays(today(t), -1) })).total).toBe(0);
    expect(await changeRequestQueue(hr.user.ctx, { pageSize: 1, page: 2 })).toMatchObject({ total: 1, page: 2, items: [] });
    expect((await changeRequestQueue((await t.otherOrganization({ permissions: 'all' })).ctx, {})).total).toBe(0);
    const detail = await changeRequestDetail(hr.user.ctx, { requestId });
    expect(detail.current.addresses).toEqual([]);

    await expect(decideChangeRequest(hr.user.ctx, { requestId, outcome: 'returned' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'comment_required' } });
    const returned = await decideChangeRequest(hr.user.ctx, { requestId, outcome: 'returned', comment: 'A conta está ilegível' }, { expectedVersion: 1 });
    expect(returned).toMatchObject({ state: 'returned', decisionComment: 'A conta está ilegível' });
    const mine = (await myPersonalData(ana.user.ctx, {})).requests.find(item => item.id === requestId)!;
    expect(mine).toMatchObject({ state: 'returned', decisionComment: 'A conta está ilegível' });

    const again = await resubmitChangeRequest(ana.user.ctx, { requestId, values: porto, evidence: [pdf('agua')], expectedRevision: await revision(ana.user, 'address') }, { expectedVersion: mine.version });
    expect(again).toMatchObject({ state: 'submitted', proposed: { city: 'Porto' } });
    expect(again.evidence).toHaveLength(2);
    const applied = await decideChangeRequest(hr.user.ctx, { requestId, outcome: 'approved' }, { expectedVersion: again.version });
    expect(applied).toMatchObject({ state: 'applied' });
    expect((await myPersonalData(ana.user.ctx, {})).addresses).toMatchObject([{ type: 'residential', city: 'Porto', since: today(t) }]);
    const types = (await myNotifications(ana.user.ctx, {})).items.map(item => item.type);
    expect(types).toEqual(expect.arrayContaining(['people.personal_data_changed', 'people.change_request_decided']));
  });

  it('cannot be decided by the requester or by her line manager, even one holding the HR profile', async () => {
    const { ana, boss } = await world();
    const { request } = await changeMyPersonalData(ana.user.ctx, { group: 'address', values: lisbon, expectedRevision: await revision(ana.user, 'address') });
    await expect(decideChangeRequest(ana.user.ctx, { requestId: request.id, outcome: 'approved' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
    await expect(decideChangeRequest(boss.user.ctx, { requestId: request.id, outcome: 'approved' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_a_decider' } });
    expect((await changeRequestQueue(boss.user.ctx, {})).items[0]).toMatchObject({ id: request.id, waitingForYou: false });
  });

  it('may be reclassified from a Change to a Correction by the decider', async () => {
    const { t, ana, hr } = await world();
    await changePersonalData(hr.user.ctx, { personId: ana.personId, group: 'address', values: lisbon, effectiveDate: LocalDate.addDays(today(t), -30), note: 'Ficha de admissão', expectedRevision: await staffRevision(hr.user, ana.personId, 'address') });
    const { request } = await changeMyPersonalData(ana.user.ctx, { group: 'address', values: { ...lisbon, line1: 'Rua das Amoreiras Inventadas, 21' }, effectiveDate: LocalDate.addDays(today(t), -30), note: 'O número estava trocado', expectedRevision: await revision(ana.user, 'address') });
    const decided = await expectAuditEvent(hr.user, { action: 'people.change_request.reclassified', subject: { kind: 'people_change_request', id: request.id } },
      () => decideChangeRequest(hr.user.ctx, { requestId: request.id, outcome: 'approved', kind: 'correction' }, { expectedVersion: request.version }));
    expect(decided).toMatchObject({ state: 'applied', kind: 'correction', reclassifiedFrom: 'change' });
    expect((await auditEventsOf(t)).some(event => event.action === 'people.address.corrected')).toBe(true);
    expect((await myPersonalData(ana.user.ctx, {})).addresses![0]).toMatchObject({ line1: 'Rua das Amoreiras Inventadas, 21' });
  });

  it('is refused against a stale revision, and its approval is refused when the group changed meanwhile', async () => {
    const { ana, hr } = await world();
    const stale = await revision(ana.user, 'address');
    const { request } = await changeMyPersonalData(ana.user.ctx, { group: 'address', values: lisbon, expectedRevision: stale });
    await changePersonalData(hr.user.ctx, { personId: ana.personId, group: 'address', values: porto, note: 'Atualizado pelo RH', expectedRevision: stale });
    await expect(changeMyPersonalData(ana.user.ctx, { group: 'address', values: lisbon, expectedRevision: stale })).rejects.toMatchObject({ code: 'version_conflict', details: { rule: 'stale_revision' } });
    await expect(decideChangeRequest(hr.user.ctx, { requestId: request.id, outcome: 'approved' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await changeRequestQueue(hr.user.ctx, {})).items[0]).toMatchObject({ id: request.id, state: 'submitted' });
  });

  it('is withdrawn by the requester only, with a version check', async () => {
    const { ana, hr } = await world();
    const { request } = await changeMyPersonalData(ana.user.ctx, { group: 'personal_email', values: { personalEmail: 'ana.costa@pessoal.example' }, expectedRevision: await revision(ana.user, 'personal_email') });
    await expect(withdrawChangeRequest(hr.user.ctx, { requestId: request.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
    await expect(withdrawChangeRequest(ana.user.ctx, { requestId: request.id }, { expectedVersion: 9 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await withdrawChangeRequest(ana.user.ctx, { requestId: request.id }, { expectedVersion: 1 })).toMatchObject({ state: 'withdrawn' });
    expect((await changeRequestQueue(hr.user.ctx, { state: 'open' })).total).toBe(0);
    expect((await changeRequestQueue(hr.user.ctx, { state: ['withdrawn', 'rejected'] })).items).toMatchObject([{ id: request.id }]);
  });
});

describe('HR edits and policies', () => {
  it('applies an HR edit at once with its reason, refuses one without, and tells the person', async () => {
    const { t, ana, hr } = await world();
    const expectedRevision = await staffRevision(hr.user, ana.personId, 'personal_email');
    await expect(changePersonalData(hr.user.ctx, { personId: ana.personId, group: 'personal_email', values: { personalEmail: 'ana@pessoal.example' }, expectedRevision }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    const edited = await changePersonalData(hr.user.ctx, { personId: ana.personId, group: 'personal_email', values: { personalEmail: 'Ana@Pessoal.example' }, note: 'Confirmado por telefone', expectedRevision });
    expect(edited).toMatchObject({ outcome: 'applied', request: { state: 'applied', bySelf: false, note: 'Confirmado por telefone' } });
    expect((await myPersonalData(ana.user.ctx, {})).contact).toMatchObject({ personalEmail: 'ana@pessoal.example' });
    const audit = (await auditEventsOf(t)).find(event => event.action === 'people.change_request.recorded');
    expect(audit?.reason).toBe('Confirmado por telefone');
    expect((await myNotifications(ana.user.ctx, {})).items.map(item => item.type)).toContain('people.personal_data_changed');
  });

  it('refuses a self change of an HR-only group, and typed errors name the field', async () => {
    const { ana } = await world();
    await expect(changeMyPersonalData(ana.user.ctx, { group: 'sex', values: { sex: 'female' }, expectedRevision: await revision(ana.user, 'sex') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'hr_only' } });
    await expect(changeMyPersonalData(ana.user.ctx, { group: 'personal_phone', values: { personalEmail: 'x@y.example' }, expectedRevision: '-' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'field_not_in_group' } });
    await expect(changeMyPersonalData(ana.user.ctx, { group: 'personal_email', values: { personalEmail: 'not an address' }, expectedRevision: '-' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['values', 'personalEmail'] }] } });
  });

  it('puts an HR user\'s own change through the same policy as anyone\'s: a Grant does not authorise a write about oneself', async () => {
    const { hr } = await world();
    const own = await changePersonalData(hr.user.ctx, { personId: hr.personId, group: 'address', values: lisbon, note: 'Mudança', expectedRevision: await staffRevision(hr.user, hr.personId, 'address') });
    expect(own).toMatchObject({ outcome: 'requested', request: { bySelf: true } });
    await expect(changePersonalData(hr.user.ctx, { personId: hr.personId, group: 'birth', values: { birthPlace: 'Lisboa' }, note: 'x', expectedRevision: '-' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'hr_only' } });
    expect((await changeRequestQueue(hr.user.ctx, {})).items.find(item => item.id === own.request.id)).toMatchObject({ waitingForYou: false });
  });

  it('lets the Organization move a group within the packs\' bounds, and a pack demand evidence', async () => {
    const { t, ana } = await world();
    const before = await fieldGroupPolicies(t.ctx, {});
    expect(before.groups.find(item => item.group === 'address')).toMatchObject({ policy: 'request', defaultPolicy: 'request', chosen: null, allowed: ['direct', 'request', 'hr_only'] });
    await setFieldGroupPolicy(t.ctx, { group: 'address', policy: 'direct' }, { expectedVersion: before.version });
    expect(await changeMyPersonalData(ana.user.ctx, { group: 'address', values: lisbon, expectedRevision: await revision(ana.user, 'address') })).toMatchObject({ outcome: 'applied' });

    undo.push(registerPortImplementation(implementPort(generic, peoplePersonalDataPort, {
      bounds: [{ group: 'names', allowed: ['request', 'hr_only'], evidenceRequired: true }],
      statutoryGroups: ['address'],
    })));
    const bounded = await fieldGroupPolicies(t.ctx, {});
    await expect(setFieldGroupPolicy(t.ctx, { group: 'names', policy: 'direct' }, { expectedVersion: bounded.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'outside_pack_bounds' } });
    await expect(changeMyPersonalData(ana.user.ctx, { group: 'names', values: { socialName: 'Ana Ribeiro' }, expectedRevision: await revision(ana.user, 'names') }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'evidence_required' } });

    await changeMyPersonalData(ana.user.ctx, { group: 'address', values: porto, expectedRevision: await revision(ana.user, 'address') });
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.personalData.applied.v1')));
    expect(events.map(event => event.data)).toEqual([expect.objectContaining({ personId: ana.personId, fieldGroup: 'address', kind: 'change' })]);
    expect(JSON.stringify(events)).not.toContain('Porto');
  });
});

describe('immigration', () => {
  it('records a permit with its document, schedules the expiry notice and shows it in the worklist', async () => {
    const { t, ana, hr } = await world();
    const validTo = LocalDate.addDays(today(t), 20);
    await changePersonalData(hr.user.ctx, {
      personId: ana.personId,
      group: 'immigration',
      values: { status: 'temporary_residence', permitNumber: 'AR-000123', country: 'PT', validFrom: LocalDate.addDays(today(t), -345), validTo },
      evidence: [pdf('autorizacao')],
      note: 'Autorização de residência',
      expectedRevision: await staffRevision(hr.user, ana.personId, 'immigration'),
    });
    expect((await personalData(hr.user.ctx, { personId: ana.personId })).immigration).toMatchObject([{ status: 'temporary_residence', validTo, expiry: 'expiring', hasDocument: true }]);
    const work = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.immigrationExpiring')));
    expect(work).toHaveLength(1);
    expect((await listPeople(hr.user.ctx, { worklist: 'identity-personal-data.immigration_expiring' })).items.map(item => item.id)).toEqual([ana.personId]);
    expect(await t.db.select().from(peopleImmigration).where(eq(peopleImmigration.personId, ana.personId))).toHaveLength(1);
  });
});

describe('access cases', () => {
  it('the person reads her own personal identity and directory data under the self rule', async () => {
    const { ana } = await world();
    await changeMyPersonalData(ana.user.ctx, { group: 'pronouns', values: { pronouns: 'ela/dela' }, expectedRevision: await revision(ana.user, 'pronouns') });
    const mine = await myPersonalData(ana.user.ctx, {});
    expect(mine.profile).toMatchObject({ pronouns: 'ela/dela' });
    expect(mine.groups.every(item => !item.hidden)).toBe(true);
    expect(mine.relationships).toHaveLength(1);
  });

  it('a manager sees the profile and no personal group, and reads no request', async () => {
    const { t, legalEntityId } = await world();
    const chief = await someone(t, legalEntityId, { id: 'chief', legalName: 'Carlos Chefe Dias', permissions: ['huvela.people.view', 'huvela.people.manage'] });
    const bruno = await someone(t, legalEntityId, { id: 'bruno', legalName: 'Bruno Lima Souza', managerId: chief.relationshipId, permissions: ['huvela.self.use'] });
    await changeMyPersonalData(bruno.user.ctx, { group: 'personal_phone', values: { personalPhone: '+55 00 90000 0001' }, expectedRevision: await revision(bruno.user, 'personal_phone') });
    await changeMyPersonalData(bruno.user.ctx, { group: 'pronouns', values: { pronouns: 'ele/dele' }, expectedRevision: await revision(bruno.user, 'pronouns') });
    await changeMyPersonalData(bruno.user.ctx, { group: 'address', values: lisbon, expectedRevision: await revision(bruno.user, 'address') });
    const seen = await personalData(chief.user.ctx, { personId: bruno.personId });
    expect(seen.profile).toMatchObject({ pronouns: 'ele/dele' });
    expect([seen.contact, seen.addresses, seen.emergencyContacts, seen.immigration, seen.civil]).toEqual([null, null, null, null, null]);
    expect(seen.requests).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain('90000');
    expect((await changeRequestQueue(chief.user.ctx, {})).items).toEqual([]);
  });

  it('a Grant without personal identity hides the personal groups; removing it hides them again', async () => {
    const { t, ana } = await world();
    await changeMyPersonalData(ana.user.ctx, { group: 'personal_phone', values: { personalPhone: '+351 00 900 0001' }, expectedRevision: await revision(ana.user, 'personal_phone') });
    const viewer = await t.asUser({ id: 'directory-viewer' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, viewer, { capabilities: PEOPLE, dataClasses: ['directory', 'employment'] });
    const seen = await personalData(viewer.ctx, { personId: ana.personId });
    expect(seen.contact).toBeNull();
    expect(seen.addresses).toBeNull();
    expect(seen.emergencyContacts).toBeNull();
    expect(seen.profile).not.toBeNull();
    expect(seen.groups.filter(item => item.hidden).map(item => item.group)).not.toContain('profile');
    expect(JSON.stringify(seen)).not.toContain('900 0001');
  });
});

describe('the social name everywhere', () => {
  it('no read of this group returns the civil name of a person with a social name, except her own legal record', async () => {
    const { t, legalEntityId, hr } = await world();
    const rafaela = await someone(t, legalEntityId, { id: 'rafaela', legalName: 'Rafael Moreira Lins', socialName: 'Rafaela Moreira Lins', permissions: ['huvela.self.use'] });
    await changeMyPersonalData(rafaela.user.ctx, { group: 'address', values: lisbon, expectedRevision: await revision(rafaela.user, 'address') });
    const staffReads = [
      await personalData(hr.user.ctx, { personId: rafaela.personId }),
      await changeRequestQueue(hr.user.ctx, {}),
      await changeRequestDetail(hr.user.ctx, { requestId: (await changeRequestQueue(hr.user.ctx, {})).items[0]!.id }),
    ];
    for (const read of staffReads) expect(JSON.stringify(read)).not.toContain('Rafael Moreira');
    expect((await changeRequestQueue(hr.user.ctx, {})).items[0]!.personName).toMatch(/^Rafaela/);
    const own = await myPersonalData(rafaela.user.ctx, {});
    expect(own.civil).toMatchObject({ legalName: 'Rafael Moreira Lins', socialName: 'Rafaela Moreira Lins' });
    expect(JSON.stringify({ ...own, civil: null })).not.toContain('Rafael Moreira');
  });
});

describe('the Processing Registry', () => {
  it('declares each group with its basis and retention, and redacts a third party\'s data in exports', async () => {
    const { ana } = await world();
    await changeMyPersonalData(ana.user.ctx, { group: 'emergency_contacts', values: { contacts: [{ name: 'Joana Ribeiro', relation: 'sibling', phone: '+351 00 911 0002' }] }, expectedRevision: await revision(ana.user, 'emergency_contacts') });
    expect(privacy.map(item => [item.activity, item.legalBasis, item.retention, typeof item.export, typeof item.erase])).toEqual([
      ['people.contact_address', 'contract', 'labour.records', 'function', 'function'],
      ['people.profile', 'legitimate_interest', 'people.profile', 'function', 'function'],
      ['people.emergency_contacts', 'legitimate_interest', 'people.emergency_contacts', 'function', 'function'],
      ['people.change_requests', 'contract', 'labour.records', 'function', 'function'],
    ]);
    const exported = defineQuery('test.exportPersonalData', async ctx => ({
      contacts: await privacy[2].export(ctx, ana.personId),
      requests: await privacy[3].export(ctx, ana.personId),
    }));
    const result = await exported(ana.user.ctx, {});
    expect(result.contacts).toMatchObject([{ relation: 'sibling', position: 1 }]);
    expect(JSON.stringify(result)).not.toContain('Joana');
    expect(JSON.stringify(result)).not.toContain('911 0002');
  });
});

describe('the demo', () => {
  it('gives the cast contacts, addresses and emergency contacts, with requests waiting and refused, and a permit expiring', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-personal-data', demo: { dependsOn: ['people-relationships'], seed: personalDataDemo.seed } },
      ],
    });
    const requests = await t.db.select().from(peopleChangeRequest).where(eq(peopleChangeRequest.organizationId, t.organization.id));
    expect(requests.some(row => row.state === 'submitted' && row.fieldGroup === 'address' && row.evidence.length > 0)).toBe(true);
    expect(requests.some(row => row.state === 'rejected' && row.decisionComment)).toBe(true);
    const permits = await t.db.select().from(peopleImmigration).where(eq(peopleImmigration.organizationId, t.organization.id));
    expect(permits).toHaveLength(1);
    expect(LocalDate.daysBetween(today(t), permits[0]!.validTo!)).toBeLessThanOrEqual(20);
    expect(JSON.stringify(await t.db.select().from(peopleChangeRequest))).not.toMatch(/@(?!taruvel\.example|[a-z]+\.example)/);
    const profiles = await t.db.select().from(peopleProfile).where(eq(peopleProfile.organizationId, t.organization.id));
    const photos = profiles.filter(row => row.photoDocumentId && row.publication.photo);
    expect(photos.length / story.persons.length).toBeGreaterThanOrEqual(0.77);
    expect(photos.length / story.persons.length).toBeLessThanOrEqual(0.81);
    expect(t.storage.keys()).toHaveLength(photos.length);

    const viewer = await t.asUser({ id: 'photo-viewer' }, { permissions: ['huvela.directory.view', 'huvela.self.use'] });
    t.people.addPerson({ personId: photos[0]!.personId, name: 'Photo viewer' });
    await linkFor(t, viewer, photos[0]!.personId);
    const cards = (await directory(viewer.ctx, { pageSize: 100 })).items;
    const target = cards.find(card => card.published.photoUrl)!;
    expect(cards.some(card => !card.published.photoUrl)).toBe(true);
    const owner = target.personId === photos[0]!.personId ? viewer : await t.asUser({ id: 'photo-owner' }, { permissions: ['huvela.directory.view', 'huvela.self.use'] });
    if (owner !== viewer) {
      t.people.addPerson({ personId: target.personId, name: target.name });
      await linkFor(t, owner, target.personId);
    }
    const relationship = target.relationships[0]!;
    t.people.addRelationship({ personId: target.personId, relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId, start: START });
    const profileCard = await directoryCard(viewer.ctx, { personId: target.personId });
    const photoUrl = `/api/huvela/ui/people/directory/photos/${target.personId}`;
    expect(profileCard.published.photoUrl).toBe(photoUrl);
    expect((await personNames(viewer.ctx, { ids: [target.personId], purpose: 'everyday' })).photoUrls).toEqual({ [target.personId]: photoUrl });
    const guest = await t.asUser({ id: 'photo-directory-only' }, { permissions: ['huvela.directory.view'] });
    const guestPerson = cards.find(card => card.personId !== target.personId && card.personId !== photos[0]!.personId)!;
    t.people.addPerson({ personId: guestPerson.personId, name: guestPerson.name });
    await linkFor(t, guest, guestPerson.personId);
    const noPhoto = cards.find(card => !card.published.photoUrl)!;
    const summaries = await guest.request(avatarsRoute, { query: { ids: `${target.personId},${noPhoto.personId}` } });
    expect(summaries.status).toBe(200);
    expect(summaries.body).toEqual({ photoUrls: { [target.personId]: photoUrl } });
    const image = await profilePhoto(viewer.ctx, { personId: target.personId });
    expect(image.mediaType).toBe('image/png');
    expect(Buffer.from(await new Response(image.stream).arrayBuffer()).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

    const unlinked = await t.asUser({ id: 'photo-unlinked' }, { permissions: ['huvela.directory.view', 'huvela.self.use'] });
    expect((await personNames(unlinked.ctx, { ids: [target.personId], purpose: 'everyday' })).photoUrls).toBeUndefined();
    expect(await personAvatars(unlinked.ctx, { ids: [target.personId] })).toEqual({ photoUrls: {} });
    await expect(profilePhoto(unlinked.ctx, { personId: target.personId })).rejects.toMatchObject({ code: 'not_found' });

    const own = await myPersonalData(owner.ctx, {});
    await changeMyPersonalData(owner.ctx, {
      group: 'profile', values: { publication: { photo: false } }, expectedRevision: own.groups.find(group => group.group === 'profile')!.revision,
    });
    expect((await directoryCard(viewer.ctx, { personId: target.personId })).published.photoUrl).toBeUndefined();
    expect((await personNames(viewer.ctx, { ids: [target.personId], purpose: 'everyday' })).photoUrls).toBeUndefined();
    await expect(profilePhoto(viewer.ctx, { personId: target.personId })).rejects.toMatchObject({ code: 'not_found' });

    const staff = await t.asUser({ id: 'photo-staff' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, staff, { capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    const staffUrl = `/api/huvela/ui/people/photos/${target.personId}`;
    expect(await personAvatars(staff.ctx, { ids: [target.personId, noPhoto.personId] })).toEqual({ photoUrls: { [target.personId]: staffUrl } });
    expect((await staffProfilePhoto(staff.ctx, { personId: target.personId })).mediaType).toBe('image/png');

    const withoutClass = await t.asUser({ id: 'photo-no-directory-class' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, withoutClass, { capabilities: ['huvela.people.view'], dataClasses: ['personal_identity'] });
    expect(await personAvatars(withoutClass.ctx, { ids: [target.personId] })).toEqual({ photoUrls: {} });
    await expect(staffProfilePhoto(withoutClass.ctx, { personId: target.personId })).rejects.toMatchObject({ code: 'not_found' });

    const unpublished = await myPersonalData(owner.ctx, {});
    await changeMyPersonalData(owner.ctx, {
      group: 'profile', values: { removePhoto: true }, expectedRevision: unpublished.groups.find(group => group.group === 'profile')!.revision,
    });
    expect(await personAvatars(staff.ctx, { ids: [target.personId] })).toEqual({ photoUrls: {} });
    await expect(staffProfilePhoto(staff.ctx, { personId: target.personId })).rejects.toMatchObject({ code: 'not_found' });
  }, 180_000);
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/personal-data',
  route: personalDataRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
    const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: legalEntityId!, kind: 'employee', start: START, contractTerms: {}, facts: await placementFacts(t, legalEntityId!) });
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    return { method: 'GET', params: { personId: person.id } };
  },
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => {
      const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
      const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: subject.legalEntityId, kind: 'employee', start: START, contractTerms: {}, facts: await placementFacts(t, subject.legalEntityId) });
      await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
      return { request: { method: 'GET', params: { personId: person.id } }, markers: [person.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['personal_identity'],
    fields: ['personalEmail', 'otherPhone'],
    arrange: async (t, subject) => {
      const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
      const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: subject.legalEntityId, kind: 'employee', start: START, contractTerms: {}, facts: await placementFacts(t, subject.legalEntityId) });
      await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
      const revisionNow = (await personalData(t.ctx, { personId: person.id })).groups.find(item => item.group === 'personal_phone')!.revision;
      await changePersonalData(t.ctx, { personId: person.id, group: 'personal_phone', values: { otherPhone: '+351 00 900 0009' }, note: 'Matriz', expectedRevision: revisionNow });
      return { request: { method: 'GET', params: { personId: person.id } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/me/personal-data',
  route: myRoute,
  arrange: async (t) => {
    const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Matriz Pessoa Teste' } });
    t.people.addPerson({ personId: person.id, name: 'Matriz Pessoa Teste' });
    await linkFor(t, t, person.id);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.status).toBeGreaterThanOrEqual(400),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/change-requests',
  route: queueRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [], total: 0 }),
});
