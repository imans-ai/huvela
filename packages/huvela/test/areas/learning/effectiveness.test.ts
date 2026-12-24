import { expect, it } from 'vitest';
import { closeReaction, effectiveness, enrol, publishItemVersion, recordActivity, saveInstructor, saveItem } from '../../../server/areas/learning';
import { privacy } from '../../../server/areas/learning/privacy';
import { drainOutbox } from '../../../server/kernel/outbox';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { myAdmissions, submitAnswers } from '../../../server/kernel/questionnaire';
import { runDue } from '../../../server/kernel/scheduler';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

it('invites anonymous reactions on completion, suppresses a small cohort and opens identified follow-ups when due', async () => {
  const clock = manualClock(Instant.parse('2026-11-14T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  const jobs = await t.asMachine({ id: 'learning-work', label: 'Learning work' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const start = LocalDate.parse('2026-10-01');
  const manager = t.people.addRelationship({ name: 'Teresa Luz', start, legalEntityId: legalEntityId! });
  const worker = t.people.addRelationship({ name: 'Rui Luz', start, legalEntityId: legalEntityId!, managerId: manager.relationshipId });
  await linkFor(t, t, manager.personId);
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.view'], dataClasses: ['development'] });
  const learner = await t.asUser({ id: 'reaction-learner' }, { permissions: ['huvela.learning.my_records', 'huvela.self.use'] });
  await linkFor(t, learner, worker.personId);
  const owner = await saveInstructor(t.ctx, { personId: manager.personId, name: 'Teresa Luz', qualification: 'Operations' });
  const draft = await saveItem(t.ctx, { code: 'reaction', definition: { title: 'Quality', programmeOwnerId: owner.id, activities: [
    { key: 'main', kind: 'text', required: true, parameters: { title: 'Read', text: 'Read the work plan.' } },
  ] } });
  const version = await publishItemVersion(t.ctx, { itemId: draft.id });
  const en = await enrol(t.ctx, { itemId: draft.id, relationshipId: worker.relationshipId });
  await recordActivity(learner.ctx, { enrolmentId: en.id, activityKey: 'main', action: 'open' });
  await recordActivity(learner.ctx, { enrolmentId: en.id, activityKey: 'main', action: 'confirm' });
  await drainOutbox(jobs.ctx);
  const [reaction] = await myAdmissions(learner.ctx, {});
  expect(reaction).toMatchObject({ identityMode: 'anonymous' });
  await submitAnswers(learner.ctx, { admissionId: reaction!.id, answers: { useful: 5 } });
  expect(await effectiveness(t.ctx, { itemId: draft.id })).toMatchObject({ enrolled: 1, completed: 1, application: { upcoming: 1 }, reactions: [{ state: 'collecting' }] });
  await expect(closeReaction(learner.ctx, { itemVersionId: version.id })).rejects.toMatchObject({ code: 'no_access' });
  await expectAuditEvent(t, { action: 'learning.reaction.closed' }, () => closeReaction(t.ctx, { itemVersionId: version.id }));
  expect(await effectiveness(t.ctx, { itemId: draft.id })).toMatchObject({ reactions: [{ state: 'suppressed' }] });
  clock.advance(Duration.hours(60 * 24));
  await runDue(jobs.ctx);
  expect(await effectiveness(t.ctx, { itemId: draft.id })).toMatchObject({ application: { opened: 1, due: 0 } });
  expect(await myAdmissions(learner.ctx, {})).toEqual(expect.arrayContaining([expect.objectContaining({ identityMode: 'identified' })]));
});
