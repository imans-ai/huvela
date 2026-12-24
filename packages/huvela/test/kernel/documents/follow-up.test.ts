/**
 * The HR follow-up of a Policy Document, through the documents entry point: `policyStatus` counts
 * the member list by state for every published version (accepted, pending, not applicable, no
 * sign-in, kiosk only), names only the members inside the reader's population and says how many of
 * each state are outside it; an earlier Acceptance never counts for a newer version, and nothing
 * turns an unanswered request into an Acceptance. The receipt a person sees after accepting carries
 * the version number and how it was accepted.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AcceptanceRequestView, type PolicyVersionFollowUp, acceptDocument, acceptanceToShow, addPolicyMembers, createPolicy, myAcceptances,
  pendingAcceptances, policyStatus, publishPolicyVersion, withdrawAcceptanceRequest,
} from '../../../server/kernel/documents';
import { defaults } from '../../../server/kernel/documents/defaults';
import { privacy } from '../../../server/kernel/documents/privacy';
import { acceptanceRequest } from '../../../server/kernel/documents/schema';
import type { Id } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);

const cleanups: (() => void)[] = [];
beforeAll(() => {
  cleanups.push(registerProcessingDeclarations(privacy.map(declaration => ({ module: 'documents', declaration }))));
  cleanups.push(registerDefaults('documents', defaults));
});
afterAll(() => cleanups.forEach(cleanup => cleanup()));

/**
 * Ana, Bruno and Carla work at the first Legal Entity, Dora at the second; Fabio has no Host User.
 * Ana, Bruno and Dora sign in; Carla signs in too, but her request for the second version is
 * withdrawn.
 */
async function arrange(t: TestContext) {
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
  const [first, second] = await testLegalEntities(t, 2);
  const add = (name: string, legalEntityId: Id) => t.people.addRelationship({ name, legalEntityId, start: day('2024-01-02') });
  const ana = add('Ana Teste', first!);
  const bruno = add('Bruno Teste', first!);
  const carla = add('Carla Teste', first!);
  const dora = add('Dora Teste', second!);
  const edu = add('Edu Teste', first!);
  const fabio = add('Fabio Teste', first!);
  const user = async (id: string, personId: Id) => {
    const session = await t.asUser({ id }, { permissions: ['huvela.self.use'] });
    await linkFor(t, session, personId);
    return session;
  };
  return {
    first: first!,
    second: second!,
    ana,
    bruno,
    carla,
    dora,
    edu,
    fabio,
    anaUser: await user('ana', ana.personId),
    brunoUser: await user('bruno', bruno.personId),
    carlaUser: await user('carla', carla.personId),
    doraUser: await user('dora', dora.personId),
    eduUser: await user('edu', edu.personId),
  };
}

async function accept(user: TestContext): Promise<AcceptanceRequestView> {
  const [request] = await pendingAcceptances(user.ctx, {});
  if (!request) throw new Error('nothing pending');
  const shown = await acceptanceToShow(user.ctx, { requestId: request.id });
  return acceptDocument(user.ctx, { requestId: request.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: request.version });
}

/**
 * Version 1 to Ana, Bruno, Carla, Dora and Fabio; Ana accepts it. Version 2 to all of them; Bruno
 * accepts it and Carla's request is withdrawn. Edu joins after version 2.
 */
async function story(t: TestContext) {
  const cast = await arrange(t);
  const created = await createPolicy(t.ctx, {
    legalEntityId: cast.first,
    title: 'Safety rules',
    text: 'Wear the protective equipment of your post.',
    members: { list: [cast.ana, cast.bruno, cast.carla, cast.dora, cast.fabio].map(person => ({ relationshipId: person.relationshipId })) },
  });
  await accept(cast.anaUser);
  const second = await publishPolicyVersion(t.ctx, { policyId: created.id, text: 'Mind the new forklift lanes.', reason: 'New lanes' }, { expectedVersion: created.version });
  await accept(cast.brunoUser);
  const [carlaRequest] = await t.db.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.personId, cast.carla.personId), eq(acceptanceRequest.versionId, second.currentVersionId!), eq(acceptanceRequest.state, 'pending')));
  await withdrawAcceptanceRequest(t.ctx, { requestId: carlaRequest!.id, reason: 'Moved to the office' }, { expectedVersion: carlaRequest!.version });
  await addPolicyMembers(t.ctx, { policyId: created.id, members: [{ relationshipId: cast.edu.relationshipId }] }, { expectedVersion: second.version });
  return { ...cast, policyId: created.id, firstVersionId: created.currentVersionId!, secondVersionId: second.currentVersionId! };
}

const statesOf = (version: PolicyVersionFollowUp) => Object.fromEntries(version.people.map(person => [person.name, person.state]));

describe('the follow-up of a policy, per version', () => {
  it('counts the member list by state for every published version, newest first', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = await story(t);

    const status = await policyStatus(t.ctx, { policyId: s.policyId });
    expect(status.versions.map(version => [version.number, version.current])).toEqual([[2, true], [1, false]]);
    const [second, first] = status.versions;

    expect(second).toMatchObject({ versionId: s.secondVersionId, counts: { accepted: 1, pending: 3, not_applicable: 1, no_sign_in: 1, kiosk_only: 0 } });
    expect(statesOf(second!)).toEqual({
      'Ana Teste': 'pending',
      'Bruno Teste': 'accepted',
      'Carla Teste': 'not_applicable',
      'Dora Teste': 'pending',
      'Edu Teste': 'pending',
      'Fabio Teste': 'no_sign_in',
    });
    // Ana's Acceptance of version 1 does not count for version 2; only Bruno's Acceptance has an instant.
    expect(second!.people.filter(person => person.acceptedAt !== null).map(person => person.name)).toEqual(['Bruno Teste']);

    // On version 1, Bruno was asked and never accepted before it was superseded; Edu was never asked.
    expect(first).toMatchObject({ versionId: s.firstVersionId, counts: { accepted: 1, pending: 3, not_applicable: 1, no_sign_in: 1, kiosk_only: 0 } });
    expect(statesOf(first!)).toMatchObject({ 'Ana Teste': 'accepted', 'Bruno Teste': 'pending', 'Carla Teste': 'pending', 'Edu Teste': 'not_applicable', 'Fabio Teste': 'no_sign_in' });
    expect(status.versions.every(version => Object.values(version.hidden).every(count => count === 0))).toBe(true);
  });

  it('counts a member who lost their sign-in as unable to accept in the app', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = await arrange(t);
    const created = await createPolicy(t.ctx, {
      legalEntityId: s.first,
      title: 'Code of conduct',
      text: 'Respect.',
      members: { list: [{ relationshipId: s.fabio.relationshipId }, { relationshipId: s.ana.relationshipId }] },
    });
    const [version] = (await policyStatus(t.ctx, { policyId: created.id })).versions;
    expect(version!.counts).toMatchObject({ pending: 1, no_sign_in: 1 });
    expect(statesOf(version!)).toEqual({ 'Ana Teste': 'pending', 'Fabio Teste': 'no_sign_in' });
  });

  it('names only the members inside the reader\'s population and counts the rest as hidden', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = await story(t);
    const reader = await t.asUser({ id: 'reader' }, { permissions: 'all' });
    await grantFor(t, reader, { capabilities: ['huvela.documents.view'], legalEntityIds: [s.first] });

    const status = await policyStatus(reader.ctx, { policyId: s.policyId });
    const [second, first] = status.versions;
    // The counts cover the whole list, as the policy's totals do; the names stop at the population.
    expect(second!.counts).toMatchObject({ accepted: 1, pending: 3, not_applicable: 1, no_sign_in: 1 });
    expect(second!.people.map(person => person.name)).not.toContain('Dora Teste');
    expect(second!.hidden).toEqual({ accepted: 0, pending: 1, not_applicable: 0, no_sign_in: 0, kiosk_only: 0 });
    expect(first!.hidden).toMatchObject({ pending: 1 });
    expect(JSON.stringify(status)).not.toContain(s.dora.personId);
  });

  it('is open only to who publishes policies', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = await story(t);
    await expect(policyStatus(s.anaUser.ctx, { policyId: s.policyId })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the receipt of an Acceptance', () => {
  it('says which version was accepted and how', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = await story(t);
    const mine = await myAcceptances(s.brunoUser.ctx, {});
    const accepted = mine.accepted.find(request => request.versionId === s.secondVersionId);
    expect(accepted).toMatchObject({ versionNumber: 2, acceptance: { authenticationMethod: 'host_session', level: 'acknowledgement' } });
    expect(accepted!.acceptance!.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(mine.pending).toEqual([]);
    const [waiting] = (await myAcceptances(s.anaUser.ctx, {})).pending;
    expect(waiting).toMatchObject({ versionNumber: 2, acceptance: null });
  });
});
