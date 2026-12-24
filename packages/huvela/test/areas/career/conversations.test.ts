import { expect, it } from 'vitest';
import { acknowledgeSummary, confirmInterest, conversations, myCareer, planConversation, proposeInterestOnBehalf, recordConversation } from '../../../server/areas/career';
import { register as registerProfile } from '../../../server/composition/career/profile';
import { register as registerConversations } from '../../../server/composition/career/conversations';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

registerProfile();
registerConversations();

it('keeps notes author-only, requires the other party to acknowledge and confirms an on-behalf interest', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const manager = t.people.addRelationship({ name: 'Rui Luz', legalEntityId: legalEntityId!, start: date });
  const worker = t.people.addRelationship({ name: 'Ana Luz', legalEntityId: legalEntityId!, start: date, managerId: manager.relationshipId });
  const self = await t.asUser({ id: 'worker' }, { permissions: 'all' });
  const lead = await t.asUser({ id: 'manager' }, { permissions: 'all' });
  await linkFor(t, self, worker.personId);
  await linkFor(t, lead, manager.personId);
  await grantFor(t, t, { capabilities: ['huvela.career.view'], dataClasses: ['development'] });
  const planned = await planConversation(lead.ctx, { relationshipId: worker.relationshipId, counterpartId: manager.personId, role: 'manager', date });
  const held = await expectAuditEvent(t, { action: 'career.conversation.held' }, () => recordConversation(lead.ctx, {
    conversationId: planned.id, summary: 'Explore quality roles', privateNote: 'My preparation',
  }, { expectedVersion: planned.version }));
  await expect(acknowledgeSummary(lead.ctx, { conversationId: held.id })).rejects.toMatchObject({ code: 'no_access' });
  await acknowledgeSummary(self.ctx, { conversationId: held.id }, { expectedVersion: held.version });
  expect(await conversations(self.ctx, { relationshipId: worker.relationshipId })).toMatchObject([{ summary: 'Explore quality roles', privateNote: null, acknowledgedOn: date }]);
  expect(await conversations(lead.ctx, { relationshipId: worker.relationshipId })).toMatchObject([{ privateNote: 'My preparation' }]);
  expect(await conversations(t.ctx, { relationshipId: worker.relationshipId })).toEqual([]);
  const proposed = await proposeInterestOnBehalf(lead.ctx, { relationshipId: worker.relationshipId, conversationId: held.id, target: { kind: 'direction', ref: 'specialist' } });
  expect(await myCareer(self.ctx, {})).toMatchObject({ profile: { interests: [{ state: 'proposed' }] } });
  await confirmInterest(self.ctx, { relationshipId: worker.relationshipId, interestId: proposed.interestId }, { expectedVersion: proposed.version });
  expect(await myCareer(self.ctx, {})).toMatchObject({ profile: { interests: [{ state: 'active' }] } });
});
