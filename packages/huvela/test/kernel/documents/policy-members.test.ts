/**
 * A Policy Document's member list and what the intranet may read of it, through the documents entry
 * point: `acceptanceStates` says accepted, pending or not required for the
 * version in force and nothing else; a superseded version's Acceptance does not count; a member
 * list taken from an Audience stores its members at each publication and takes nobody off;
 * `documents.policy.published.v1` is published once per version.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { defineAudience } from '../../../server/kernel/audience';
import { demo as audienceDemo } from '../../../server/kernel/audience/demo';
import {
  ACCEPTANCE_STATES, type AcceptanceRequestView, acceptDocument, acceptanceStates, acceptanceToShow, addPolicyMembers, createPolicy, listPolicies,
  pendingAcceptances, publishPolicyVersion,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { demo } from '../../../server/kernel/documents/demo';
import { privacy } from '../../../server/kernel/documents/privacy';
import { documentPolicyMember } from '../../../server/kernel/documents/schema';
import { createContext } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const MANAUS = newId();
const SAO_PAULO = newId();

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/** Ana and Bruno work at Manaus, Carla at São Paulo; each has a Host User linked to them. */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const add = (name: string, establishmentId: Id) => t.people.addRelationship({ name, legalEntityId: legalEntityId!, start: day('2024-01-02'), establishmentId });
  const ana = add('Ana Teste', MANAUS);
  const bruno = add('Bruno Teste', MANAUS);
  const carla = add('Carla Teste', SAO_PAULO);
  const user = async (id: string, personId: Id) => {
    const session = await t.asUser({ id }, { permissions: ['huvela.self.use'] });
    await linkFor(t, session, personId);
    return session;
  };
  return { legalEntityId: legalEntityId!, ana, bruno, carla, anaUser: await user('ana', ana.personId), brunoUser: await user('bruno', bruno.personId) };
}

async function accept(user: TestContext): Promise<AcceptanceRequestView> {
  const [request] = await pendingAcceptances(user.ctx, {});
  if (!request) throw new Error('nothing pending');
  const shown = await acceptanceToShow(user.ctx, { requestId: request.id });
  return acceptDocument(user.ctx, { requestId: request.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
}

const publishedEvents = (t: TestContext) => t.db.select().from(outboxEvent)
  .where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'documents.policy.published.v1')));

describe('acceptanceStates, the Follow-up List\'s read', () => {
  it('says accepted, pending or not required for the version in force, and nothing else', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno, carla, anaUser } = await arrange(t);
    const policy = await createPolicy(t.ctx, {
      legalEntityId,
      title: 'Safety rules',
      text: 'Wear the protective equipment of your post.',
      members: { list: [{ relationshipId: ana.relationshipId }, { relationshipId: bruno.relationshipId }] },
    });
    await accept(anaUser);

    const states = await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, bruno.personId, carla.personId, ana.personId] });
    expect(states).toEqual({ [ana.personId]: 'accepted', [bruno.personId]: 'pending', [carla.personId]: 'not_required' });
    // One plain state per Person asked about: no level, instant, method or version.
    expect(Object.values(states).every(state => (ACCEPTANCE_STATES as readonly string[]).includes(state))).toBe(true);
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [carla.personId] })).toEqual({ [carla.personId]: 'not_required' });
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [] })).toEqual({});
  });

  it('counts only the version in force: an Acceptance of a superseded version is pending again', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno, anaUser, brunoUser } = await arrange(t);
    const policy = await createPolicy(t.ctx, {
      legalEntityId,
      title: 'Safety rules',
      text: 'First text.',
      members: { list: [{ relationshipId: ana.relationshipId }, { relationshipId: bruno.relationshipId }] },
    });
    await accept(anaUser);
    await publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'Second text.', reason: 'New forklift lanes' }, { expectedVersion: policy.version });

    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, bruno.personId] }))
      .toEqual({ [ana.personId]: 'pending', [bruno.personId]: 'pending' });
    await accept(brunoUser);
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, bruno.personId] }))
      .toEqual({ [ana.personId]: 'pending', [bruno.personId]: 'accepted' });
  });

  it('does not count an Acceptance of another policy, and refuses an unknown policy', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, anaUser } = await arrange(t);
    const other = await createPolicy(t.ctx, { legalEntityId, title: 'Code of conduct', text: 'Respect.', members: { list: [{ relationshipId: ana.relationshipId }] } });
    await accept(anaUser);
    const policy = await createPolicy(t.ctx, { legalEntityId, title: 'Safety rules', text: 'Helmets.', members: { list: [{ relationshipId: ana.relationshipId }] } });

    expect(await acceptanceStates(t.ctx, { policyId: other.id, personIds: [ana.personId] })).toEqual({ [ana.personId]: 'accepted' });
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId] })).toEqual({ [ana.personId]: 'pending' });
    await expect(acceptanceStates(t.ctx, { policyId: newId(), personIds: [ana.personId] })).rejects.toMatchObject({ code: 'not_found' });
    const elsewhere = await createTestContext({ permissions: 'all' });
    await expect(acceptanceStates(elsewhere.ctx, { policyId: policy.id, personIds: [ana.personId] })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the policy-published event', () => {
  it('is published once per version, with ids only', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno } = await arrange(t);
    const policy = await createPolicy(t.ctx, { legalEntityId, title: 'Safety rules', text: 'First.', members: { list: [{ relationshipId: ana.relationshipId }] } });
    const first = await publishedEvents(t);
    expect(first).toHaveLength(1);
    expect(first[0]!.data).toEqual({ policyId: policy.id, documentId: policy.documentId, versionId: policy.currentVersionId });

    const added = await addPolicyMembers(t.ctx, { policyId: policy.id, members: [{ relationshipId: bruno.relationshipId }] }, { expectedVersion: policy.version });
    expect(await publishedEvents(t)).toHaveLength(1);
    const second = await publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'Second.', reason: 'Clarified' }, { expectedVersion: added.version });
    const events = await publishedEvents(t);
    expect(events).toHaveLength(2);
    expect(events.map(event => (event.data as { versionId: Id }).versionId).sort()).toEqual([policy.currentVersionId, second.currentVersionId].sort());
  });
});

describe('a member list taken from an Audience', () => {
  async function manausAudience(t: TestContext) {
    const ref = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, owner: 'documents' });
    return { audienceId: ref.audienceId, version: ref.version };
  }

  it('stores the Audience\'s members at publication and asks each of them', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno, carla } = await arrange(t);
    const audience = await manausAudience(t);
    const policy = await createPolicy(t.ctx, { legalEntityId, title: 'Plant safety rules', text: 'Helmets on the floor.', members: { audience } });

    expect(policy).toMatchObject({ memberSource: 'audience', audience, members: 2 });
    const stored = await t.db.select().from(documentPolicyMember).where(eq(documentPolicyMember.policyId, policy.id));
    expect(stored.map(row => [row.personId, row.employmentRelationshipId, row.audienceVersionId]).sort())
      .toEqual([[ana.personId, ana.relationshipId, audience.version], [bruno.personId, bruno.relationshipId, audience.version]].sort());
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, bruno.personId, carla.personId] }))
      .toEqual({ [ana.personId]: 'pending', [bruno.personId]: 'pending', [carla.personId]: 'not_required' });
  });

  it('adds who entered the Audience at the next publication, and takes nobody off', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, bruno } = await arrange(t);
    const audience = await manausAudience(t);
    const policy = await createPolicy(t.ctx, { legalEntityId, title: 'Plant safety rules', text: 'First.', members: { audience } });
    const dani = t.people.addRelationship({ name: 'Dani Teste', legalEntityId, start: day('2026-11-01'), establishmentId: MANAUS });
    const hand = t.people.addRelationship({ name: 'Edu Teste', legalEntityId, start: day('2024-01-02'), establishmentId: SAO_PAULO });
    const added = await addPolicyMembers(t.ctx, { policyId: policy.id, members: [{ relationshipId: hand.relationshipId }] }, { expectedVersion: policy.version });

    // Before the next publication, a newcomer to the Audience is not on the list.
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [dani.personId] })).toEqual({ [dani.personId]: 'not_required' });
    const second = await publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'Second.', reason: 'New lanes' }, { expectedVersion: added.version });

    expect(second.members).toBe(4);
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, bruno.personId, dani.personId, hand.personId] }))
      .toEqual({ [ana.personId]: 'pending', [bruno.personId]: 'pending', [dani.personId]: 'pending', [hand.personId]: 'pending' });
    const handRow = await t.db.select().from(documentPolicyMember).where(and(eq(documentPolicyMember.policyId, policy.id), eq(documentPolicyMember.personId, hand.personId)));
    expect(handRow[0]?.audienceVersionId).toBeNull();
  });

  it('moves to a newer version of the same Audience only, and never on a list filled by hand', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId, ana, carla } = await arrange(t);
    const audience = await manausAudience(t);
    const policy = await createPolicy(t.ctx, { legalEntityId, title: 'Plant safety rules', text: 'First.', members: { audience } });
    const wider = await defineAudience(t.ctx, {
      audienceId: audience.audienceId,
      definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }], [{ kind: 'establishment', values: [SAO_PAULO] }]] },
      owner: 'documents',
    });
    const other = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [SAO_PAULO] }]] }, owner: 'documents' });

    await expect(publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'Second.', reason: 'Wider', audience: { audienceId: other.audienceId, version: other.version } }, { expectedVersion: policy.version }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.audience_version_mismatch' });
    await expect(createPolicy(t.ctx, { legalEntityId, title: 'Mismatch', text: 'Text.', members: { audience: { audienceId: other.audienceId, version: audience.version } } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.audience_version_mismatch' });
    const second = await publishPolicyVersion(t.ctx, { policyId: policy.id, text: 'Second.', reason: 'Wider', audience: { audienceId: audience.audienceId, version: wider.version } }, { expectedVersion: policy.version });
    expect(second.audience).toEqual({ audienceId: audience.audienceId, version: wider.version });
    expect(await acceptanceStates(t.ctx, { policyId: policy.id, personIds: [ana.personId, carla.personId] }))
      .toEqual({ [ana.personId]: 'pending', [carla.personId]: 'pending' });

    const byHand = await createPolicy(t.ctx, { legalEntityId, title: 'By hand', text: 'Text.', members: { list: [{ relationshipId: ana.relationshipId }] } });
    expect(byHand).toMatchObject({ memberSource: 'list', audience: null });
    await expect(publishPolicyVersion(t.ctx, { policyId: byHand.id, text: 'Again.', reason: 'Audience', audience }, { expectedVersion: byHand.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.acceptance.errors.policy_members_by_hand' });
  });

  it('refuses a member it cannot find, under the member-list wording', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const { legalEntityId } = await arrange(t);
    await expect(createPolicy(t.ctx, { legalEntityId, title: 'Unknown', text: 'Text.', members: { list: [{ relationshipId: newId() }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.acceptance.errors.member_unknown' });
  });
});

describe('the demo', () => {
  it('publishes the plant\'s safety rules to the members of the saved Audience "Fábrica Manaus"', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
    // The cast answers the people port, as in the development load.
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await loadDemo(ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'audience', demo: audienceDemo! }, { module: 'documents', demo: demo! }] });
    const plant = (await listPolicies(ctx, {})).find(policy => policy.memberSource === 'audience');
    expect(plant).toMatchObject({ title: 'Regras de segurança da fábrica', accepted: 0 });
    expect(plant!.members).toBeGreaterThan(0);
    // One event per published version: the code of conduct, the plant's rules and the two versions
    // of the systems policy.
    expect(await publishedEvents(t)).toHaveLength(4);
  });
});
