import { describe, expect, it } from 'vitest';
import { locateSubject, withdrawConsent } from '../../../server/areas/governance';
import { addProspect, inviteToPool, poolMembershipKind, poolReview, recordPoolConsent, recordProspectNotice, searchTalent, suppressContact } from '../../../server/areas/recruiting';
import { registerCandidateContacts } from '../../../server/areas/recruiting/ports';
import { defaults as recruitingDefaults } from '../../../server/areas/recruiting/defaults';
import { demo as talentDemo } from '../../../server/areas/recruiting/talent/demo';
import { privacy } from '../../../server/areas/recruiting/talent/privacy';
import { asPersona } from '../../../server/demo';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { createContext } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { approveDisposal, confirmRetention, executeDisposal, proposeDisposal, registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import profileRoute from '../../../server/api/huvela/ui/recruiting/talent/profile.get';
import reviewRoute from '../../../server/api/huvela/ui/recruiting/talent/review.get';
import searchRoute from '../../../server/api/huvela/ui/recruiting/talent/search.get';
import { TEST_NOW, type TestContext, createTestContext, describeAccessCases, expectAuditEvent, grantFor, testLegalEntities } from '../../support';

const SEARCH = 'huvela.recruiting.talent_search';
const MANAGE = 'huvela.recruiting.manage';
const day = LocalDate.parse;
const contacts = new Map<Id, string>();
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'recruiting', declaration })));
registerDefaults('documents', documentDefaults);

const file = (name: string) => ({ name, bytes: new TextEncoder().encode('<p>Fictional test evidence.</p>'), generated: 'text/html' as const });

async function invitation(t: TestContext, personId: Id, legalEntityId: Id) {
  await ensureDefaults(t.ctx);
  const email = `${personId}@pool.example`;
  contacts.set(personId, email);
  registerCandidateContacts({
    async contactsOf(_ctx, personIds) {
      return new Map(personIds.flatMap((id) => {
        const address = contacts.get(id);
        return address ? [[id, { emails: [address], phones: [] }] as const] : [];
      }));
    },
  });
  const policy = await storeDocument(t.ctx, { type: 'policy', legalEntityId, dataClass: 'directory', title: 'Pool notice and terms', file: file('policy.html') });
  const evidence = await storeDocument(t.ctx, { type: 'other', personId, legalEntityId, dataClass: 'personal_identity', file: file('proof.html') });
  const prospect = await addProspect(t.ctx, { legalEntityId, origin: 'referred', email });
  await recordProspectNotice(t.ctx, { id: prospect.id, documentId: policy.id, versionId: policy.current!.id }, { expectedVersion: prospect.version });
  const invited = await inviteToPool(t.ctx, { personId, legalEntityId, prospectId: prospect.id });
  return { ...invited, email, proof: { id: invited.id, evidenceDocumentId: evidence.id, textDocumentId: policy.id, textVersionId: policy.current!.id } };
}

async function testPool(t: TestContext, legalEntityId: Id, expiresOn = day('2026-12-14')) {
  const personId = t.people.addRelationship({ name: 'Lia Candidate', legalEntityId, start: day('2026-01-01') }).personId;
  const invited = await invitation(t, personId, legalEntityId);
  const given = await recordPoolConsent(t.ctx, { ...invited.proof, expiresOn }, { expectedVersion: invited.version });
  return { ...given, personId, email: invited.email };
}

describe('recruiting talent', () => {
  it('loads the fictional pool and prospects through the staff operations', async () => {
    const t = await createTestContext({ permissions: 'all' });
    registerDefaults('access', accessDefaults);
    if (recruitingDefaults) registerDefaults('recruiting', recruitingDefaults);
    const ctx = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await loadDemo(ctx, { seeds: [...demoSeeds.filter(entry => entry.module === 'structure' || entry.module === 'access'), {
      module: 'recruiting', demo: { dependsOn: ['access'], async seed(seedCtx, story) {
        await talentDemo.seed(seedCtx, story);
        await asPersona(seedCtx, { story, persona: 'administrator', permissions: ['huvela.requests.manage'] }, async (admin) => {
          expect((await locateSubject(admin, { email: 'nara@talentos.example' })).matches).toMatchObject([{ kind: 'recruiting_pool_membership' }]);
          expect((await locateSubject(admin, { email: 'lidia.guedes@talentos.example' })).matches).toMatchObject([{ kind: 'recruiting_prospect' }]);
          expect((await locateSubject(admin, { email: 'katia@talentos.example' })).matches).toContainEqual(expect.objectContaining({ kind: 'recruiting_contact_suppression' }));
        });
      } },
    }] });
  });

  it('locates a contact-only Prospect and never proposes a suppressed contact again', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await grantFor(t, t, { capabilities: ['huvela.recruiting.manage', 'huvela.recruiting.talent_search'] });
    const [plant] = await testLegalEntities(t, 1);
    if (!plant) throw new Error('Missing Legal Entity');
    const input = { legalEntityId: plant, email: 'Lia@Candidate.Example', origin: 'sourced' as const };
    const prospect = await expectAuditEvent(t, { action: 'recruiting.prospect.added' }, () => addProspect(t.ctx, input));
    expect(await locateSubject(t.ctx, { email: ' lia@candidate.example ' })).toMatchObject({ matches: [{ id: prospect.id, personId: null }], personIds: [] });
    expect((await poolReview(t.ctx, {})).prospects).toMatchObject([{ id: prospect.id }]);
    await suppressContact(t.ctx, { legalEntityId: plant, email: 'lia@candidate.example', reason: 'objection' });
    expect((await poolReview(t.ctx, {})).prospects).not.toContainEqual(expect.objectContaining({ id: prospect.id }));
    await expect(addProspect(t.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'contact_suppressed' } });
  });

  it('pins evidence and expiry, and restricts and disposes only the expired membership instance', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ permissions: 'all', clock });
    await grantFor(t, t, { capabilities: [MANAGE, SEARCH, 'huvela.documents.view', 'huvela.documents.manage'] });
    const [plant, office] = await testLegalEntities(t, 2);
    const first = await testPool(t, plant!);
    const secondInvite = await invitation(t, first.personId, office!);
    const second = await recordPoolConsent(t.ctx, secondInvite.proof);
    expect(second.consent).toMatchObject({ means: 'recorded_by_staff', textVersionId: secondInvite.proof.textVersionId, evidenceDocumentId: secondInvite.proof.evidenceDocumentId, expiresOn: '2027-11-14' });
    await expect(recordPoolConsent(t.ctx, secondInvite.proof, { expectedVersion: secondInvite.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await confirmRetention(t.ctx, { legalEntityId: plant!, activity: 'recruiting.pool' });
    expect(await searchTalent(t.ctx, { search: 'lia candidate' })).toHaveLength(2);
    clock.advance(Duration.hours(30 * 24));
    expect(await searchTalent(t.ctx, {})).toMatchObject([{ id: second.id }]);
    await runDue(t.ctx);
    await drainOutbox(t.ctx);
    const retention = { activity: 'recruiting.pool', legalEntityId: plant!, personId: first.personId, instance: { kind: poolMembershipKind, id: first.id } };
    expect(await retentionStateOf(t.ctx, retention)).toMatchObject({ state: 'retained_restricted', anchor: '2026-12-14', dueOn: '2027-01-14', awaitingValidation: false });
    expect(await proposeDisposal(t.ctx, {})).toBeNull();
    clock.advance(Duration.hours(31 * 24));
    const batch = await proposeDisposal(t.ctx, {});
    expect(batch?.items).toMatchObject([{ instance: { id: first.id }, awaitingValidation: false }]);
    await approveDisposal(t.ctx, { batchId: batch!.id });
    await executeDisposal(t.ctx, { batchId: batch!.id });
    expect(await retentionStateOf(t.ctx, retention)).toMatchObject({ state: 'disposed' });
    expect(await searchTalent(t.ctx, {})).toMatchObject([{ id: second.id }]);
    await withdrawConsent(t.ctx, { id: second.consent.id, reason: 'Candidate withdrew by phone' }, { expectedVersion: second.consent.version });
    await drainOutbox(t.ctx);
    expect(await searchTalent(t.ctx, {})).toEqual([]);
  });

  it('disposes a missed notice and keeps another prospect through its own notice and silence window', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ permissions: 'all', clock });
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: [MANAGE, SEARCH, 'huvela.documents.view', 'huvela.documents.manage'] });
    const [plant] = await testLegalEntities(t, 1);
    const policy = await storeDocument(t.ctx, { type: 'policy', legalEntityId: plant!, dataClass: 'directory', file: file('notice.html') });
    await addProspect(t.ctx, { legalEntityId: plant!, origin: 'sourced', email: 'old@pool.example' });
    const newer = await addProspect(t.ctx, { legalEntityId: plant!, origin: 'referred', email: 'new@pool.example' });
    expect(await recordProspectNotice(t.ctx, { id: newer.id, documentId: policy.id, versionId: policy.current!.id })).toMatchObject({ silenceDueOn: '2027-01-13' });
    clock.advance(Duration.hours(30 * 24));
    await runDue(t.ctx);
    expect(await locateSubject(t.ctx, { email: 'old@pool.example' })).toMatchObject({ matches: [] });
    expect((await poolReview(t.ctx, {})).prospects).toMatchObject([{ id: newer.id }]);
    clock.advance(Duration.hours(30 * 24));
    await runDue(t.ctx);
    expect(await locateSubject(t.ctx, { email: 'new@pool.example' })).toMatchObject({ matches: [] });
  });
});

for (const [name, route, detail] of [['search', searchRoute, false], ['review', reviewRoute, false], ['profile', profileRoute, true]] as const) {
  const request = (personId: Id) => detail ? { query: { personId } } : { query: {} };
  describeAccessCases({
    name: `recruiting talent ${name}`,
    route,
    async arrange(t) {
      const [entity] = await testLegalEntities(t, 1);
      return request((await testPool(t, entity!)).personId);
    },
    ...(detail ? {} : { anotherOrganization: response => expect(response.body).toEqual(name === 'search' ? [] : { memberships: [], prospects: [], suppressions: [] }) }),
    population: {
      capability: SEARCH,
      expect: detail ? 'not_found' : 'absent',
      async arrange(t, subject) {
        const invited = await invitation(t, subject.personId, subject.legalEntityId);
        await recordPoolConsent(t.ctx, invited.proof);
        return { request: request(subject.personId), markers: [subject.personId] };
      },
    },
  });
}
