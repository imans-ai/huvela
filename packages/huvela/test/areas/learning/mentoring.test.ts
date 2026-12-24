import { expect, it, vi } from 'vitest';
import { acceptPair, closeRelationship, mentoring, mentoringKind, mentoringRetention, proposePair, saveProgramme, signUp } from '../../../server/areas/learning';
import { privacy } from '../../../server/areas/learning/privacy';
import { endMentorSeries, openMentorSeries } from '../../../server/areas/performance';
import { newId } from '../../../server/kernel/ids';
import { clockedItemOf, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, linkFor, testLegalEntities } from '../../support';

// This fixture supplies its own Meetings adapter; normal boot still registers Learning's rules.
vi.mock('../../../server/areas/performance', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../server/areas/performance')>();
  return { ...original, openMentorSeries: vi.fn(), endMentorSeries: vi.fn() };
});

it('opens and ends one mentor series only after both participants accept', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const start = LocalDate.parse('2026-11-14');
  const mentor = t.people.addRelationship({ name: 'Eva Paz', legalEntityId: legalEntityId!, start });
  const mentee = t.people.addRelationship({ name: 'Ivo Paz', legalEntityId: legalEntityId!, start, managerId: mentor.relationshipId });
  const a = await t.asUser({ id: 'mentor' }, { permissions: 'all' });
  const b = await t.asUser({ id: 'mentee' }, { permissions: 'all' });
  await linkFor(t, a, mentor.personId);
  await linkFor(t, b, mentee.personId);
  const seriesId = newId();
  const open = vi.mocked(openMentorSeries).mockResolvedValue({ seriesId } as Awaited<ReturnType<typeof openMentorSeries>>);
  const end = vi.mocked(endMentorSeries);
  const unregisterPrivacy = registerProcessingDeclarations(privacy.filter(declaration => declaration.activity === 'learning.mentoring').map(declaration => ({ module: 'learning', declaration })));
  try {
    const programme = await saveProgramme(a.ctx, { ownerRelationshipId: mentor.relationshipId, name: 'Learning together', purpose: 'Practice', startsOn: start, endsOn: LocalDate.addDays(start, 90) });
    await signUp(a.ctx, { programmeId: programme.id, relationshipId: mentor.relationshipId, role: 'mentor' });
    await signUp(b.ctx, { programmeId: programme.id, relationshipId: mentee.relationshipId, role: 'mentee' });
    const restricted = await saveProgramme(a.ctx, { ownerRelationshipId: mentor.relationshipId, name: 'Invite only', purpose: 'Practice', startsOn: start,
      endsOn: LocalDate.addDays(start, 90), audience: { persons: [mentor.personId] } });
    expect((await mentoring(b.ctx, {})).programmes.map(({ id }) => id)).not.toContain(restricted.id);
    await expect(signUp(b.ctx, { programmeId: restricted.id, relationshipId: mentee.relationshipId, role: 'mentee' })).rejects.toMatchObject({ code: 'no_access' });
    const pair = await proposePair(a.ctx, { programmeId: programme.id, mentorRelationshipId: mentor.relationshipId, menteeRelationshipId: mentee.relationshipId, goals: ['Practice'] });
    expect(pair).toMatchObject({ state: 'proposed', lineManager: true });
    await expect(acceptPair(t.ctx, { relationshipId: mentor.relationshipId, pairId: pair.id })).rejects.toMatchObject({ code: 'no_access' });
    const accepted = await acceptPair(a.ctx, { relationshipId: mentor.relationshipId, pairId: pair.id }, { expectedVersion: pair.version });
    expect(open).not.toHaveBeenCalled();
    await expect(acceptPair(b.ctx, { relationshipId: mentee.relationshipId, pairId: pair.id }, { expectedVersion: pair.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const active = await expectAuditEvent(t, { action: 'learning.mentoring.accepted' }, () => acceptPair(b.ctx, { relationshipId: mentee.relationshipId, pairId: pair.id }, { expectedVersion: accepted.version }));
    expect(active).toMatchObject({ state: 'active', seriesId });
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.anything(), { mentorPersonId: mentor.personId, menteePersonId: mentee.personId, programmeRef: pair.id });
    expect((await mentoring(t.ctx, {})).pairs).toEqual([]);
    await closeRelationship(b.ctx, { relationshipId: mentee.relationshipId, pairId: active.id }, { expectedVersion: active.version });
    expect(end).toHaveBeenCalledExactlyOnceWith(expect.anything(), { seriesId, reason: 'The Mentoring Relationship closed' });
    expect(await clockedItemOf(t.ctx, { clock: mentoringRetention, item: { kind: mentoringKind, id: active.id } })).toMatchObject({ dueOn: '2027-11-14' });
  }
  finally {
    unregisterPrivacy();
  }
});
