import { describe, expect, it } from 'vitest';
import { GOALS_CONFIDENTIAL, GOALS_USE, activateGoal, comment, draftGoal, goal, holdRitual, manageAudience, map, postUpdate, programmeStats, retractComment, rituals, submitReview, submitSelfAssessment, tree } from '../../../server/areas/goals';
import { Instant, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, expectAuditEvent, grantFor } from '../../support';
import { day, definition, world } from './world';

describe('Goal meetings', () => {
  it('freezes the reasons and decisions but rechecks visibility on every read', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, ana, mara, bia, caio, q4 } = await world({ clock });
    const draft = await draftGoal(ana.user.ctx, { cycleId: q4.id, owner: { kind: 'relationship', relationshipId: ana.relationshipId }, definition: definition('Improve line checks'), visibility: 'organization' });
    await activateGoal(ana.user.ctx, { goalId: draft.id });
    await postUpdate(ana.user.ctx, { goalId: draft.id, asOf: day('2026-11-14'), status: 'at_risk' });
    const meeting = await expectAuditEvent(t, { action: 'goals.ritual.held' }, () => holdRitual(mara.user.ctx, {
      kind: 'review', scope: { kind: 'cycle' }, cycleId: q4.id, heldOn: day('2026-11-14'),
      facilitatorRelationshipId: mara.relationshipId, participants: [ana.relationshipId, bia.relationshipId],
      decisions: [{ goalId: draft.id, text: 'Inspect the checklist', initiative: { title: 'Review the checklist' } }],
    }));
    clock.set(Instant.parse('2026-11-15T12:00:00Z'));
    await postUpdate(ana.user.ctx, { goalId: draft.id, asOf: day('2026-11-15'), status: 'on_track' });
    expect((await rituals(bia.user.ctx, { id: meeting.id }))[0]?.agenda).toEqual([expect.objectContaining({ goalId: draft.id, reasons: ['at_risk'] })]);
    expect((await rituals(bia.user.ctx, { id: meeting.id }))[0]?.next.participants).toEqual(expect.arrayContaining([ana.relationshipId, bia.relationshipId]));
    expect(await rituals(caio.user.ctx, { id: meeting.id })).toEqual([]);
    expect((await goal(ana.user.ctx, { goalId: draft.id })).initiatives).toEqual([expect.objectContaining({ title: 'Review the checklist', state: 'open' })]);
    await manageAudience(mara.user.ctx, { goalId: draft.id, visibility: 'confidential' });
    expect((await rituals(bia.user.ctx, { id: meeting.id }))[0]).toMatchObject({ agenda: [], decisions: [], restrictedAgendaCount: 0 });
    await expect(tree(bia.user.ctx, { goalId: draft.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(holdRitual(mara.user.ctx, {
      kind: 'review', scope: { kind: 'cycle' }, cycleId: q4.id, heldOn: day('2026-11-14'),
      facilitatorRelationshipId: mara.relationshipId, participants: [mara.relationshipId], decisions: [],
    })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'ritual_requires_group' } });

    const entry = await expectAuditEvent(t, { action: 'goals.comment.posted' }, () => comment(ana.user.ctx, { goalId: draft.id, text: 'Checklist ready for review.' }));
    await expect(retractComment(ana.user.ctx, { goalId: draft.id, commentId: entry.id }, { expectedVersion: entry.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(t, { action: 'goals.comment.retracted' }, () => retractComment(ana.user.ctx, { goalId: draft.id, commentId: entry.id }, { expectedVersion: entry.version }));
    expect((await goal(ana.user.ctx, { goalId: draft.id })).comments).toEqual([expect.objectContaining({ id: entry.id, text: null, retractedAt: expect.anything() })]);
    await submitSelfAssessment(ana.user.ctx, { goalId: draft.id, proposedOutcome: 'achieved', factors: [], note: { worked: 'Checks', didNotWork: 'Timing', learned: 'Plan checks earlier' } });
    await expect(submitReview(mara.user.ctx, { goalId: draft.id, outcome: 'achieved', comment: 'Agreed' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'open_initiatives_require_disposition' } });
    const [initiative] = (await goal(ana.user.ctx, { goalId: draft.id })).initiatives;
    await submitReview(mara.user.ctx, { goalId: draft.id, outcome: 'achieved', comment: 'Agreed', initiatives: [{ id: initiative!.id, state: 'done' }] });
    expect((await goal(ana.user.ctx, { goalId: draft.id })).initiatives[0]?.state).toBe('done');
  });

  it('excludes confidential goals from an ordinary Steward’s tree, map and statistics', async () => {
    const { t, ana, mara, bia, steward, person, q4 } = await world();
    await person('Production colleague 1');
    await person('Production colleague 2');
    const holder = await person('Grant holder', { permissions: [GOALS_USE, GOALS_CONFIDENTIAL] });
    const privateGoal = await draftGoal(mara.user.ctx, { cycleId: q4.id, owner: { kind: 'relationship', relationshipId: ana.relationshipId }, visibility: 'confidential', definition: definition('Private plan') });
    await manageAudience(mara.user.ctx, { goalId: privateGoal.id, namedViewers: [bia.relationshipId] });
    const collective = await draftGoal(steward.user.ctx, { cycleId: q4.id, owner: { kind: 'organization' }, accountableRelationshipId: mara.relationshipId, definition: definition('Internal work') });
    await manageAudience(mara.user.ctx, { goalId: collective.id, visibility: 'confidential' });
    const cases = [
      { actor: ana, allowed: true }, { actor: mara, allowed: true }, { actor: bia, allowed: true },
      { actor: steward, allowed: false }, { actor: holder, allowed: false },
    ];
    for (const { actor, allowed } of cases) {
      const read = goal(actor.user.ctx, { goalId: privateGoal.id });
      if (allowed) await expect(read).resolves.toMatchObject({ id: privateGoal.id });
      else await expect(read).rejects.toMatchObject({ code: 'not_found' });
    }
    expect((await map(steward.user.ctx, { cycleId: q4.id })).organization).toEqual([]);
    expect((await tree(steward.user.ctx, { cycleId: q4.id })).nodes).toEqual([]);
    expect(await programmeStats(steward.user.ctx, { cycleId: q4.id })).toMatchObject({ state: 'released', adoption: { numerator: 0, denominator: 8 } });
    await grantFor(t, holder.user, { capabilities: [GOALS_CONFIDENTIAL], dataClasses: ['performance'] });
    await expect(goal(holder.user.ctx, { goalId: privateGoal.id })).resolves.toMatchObject({ id: privateGoal.id });
  });
});
