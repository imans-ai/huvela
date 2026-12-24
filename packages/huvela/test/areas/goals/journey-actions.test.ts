import { expect, it } from 'vitest';
import { activateGoal, goal, myGoals, saveTemplate } from '../../../server/areas/goals';
import { journeyAction } from '../../../server/areas/journeys/engine/ports';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { Instant, manualClock } from '../../../server/kernel/time';
import { recordTestAuditEvent } from '../../support';
import { world } from './world';

it('registers Goals evidence and settles only after work is actually done', async () => {
  const w = await world({ clock: manualClock(Instant.parse('2027-01-02T12:00:00Z')) });
  const newcomer = await w.person('New hire', { start: w.h1.startsOn, managerId: w.mara.relationshipId });
  {
    const initial = journeyAction('goals.draft_initial')!;
    const settle = journeyAction('goals.settle')!;
    const template = await saveTemplate(w.t.ctx, { title: 'First month' });
    // The engine supplies the start reference for its onboarding action.
    const starter = defineCommand('test.startGoalActions', async (ctx) => {
      const input = { journeyId: newId(), relationshipId: newcomer.relationshipId, itemKey: 'goals', params: { templateIds: [template.id] }, referenceDate: w.h1.startsOn };
      return { initial: await initial.start(ctx, input), settle: await settle.start(ctx, input) };
    });
    const status = defineQuery('test.goalActionStatus', async (ctx, refs: Awaited<ReturnType<typeof starter>>) =>
      [await initial.status(ctx, refs.initial), await settle.status(ctx, refs.settle)]);
    const refs = await starter(w.t.ctx, {});
    expect(await status(w.t.ctx, refs)).toEqual(['open', 'open']);
    const draft = (await myGoals(newcomer.user.ctx, { cycleId: w.h1.id })).owned[0]!;
    expect(draft).toMatchObject({ title: 'First month', state: 'draft' });
    expect(await goal(newcomer.user.ctx, { goalId: draft.id })).toMatchObject({ setBy: 'manager' });
    await activateGoal(newcomer.user.ctx, { goalId: draft.id }, { expectedVersion: draft.version });
    expect(await status(w.t.ctx, refs)).toEqual(['done', 'open']);
    const reverse = defineCommand('test.reverseInitialGoals', async (ctx) => {
      const result = await initial.reverse(ctx, refs.initial, 'Journey cancelled');
      await recordTestAuditEvent(ctx, 'test.journey.reversed');
      return result;
    });
    expect(await reverse(w.t.ctx, {})).toBe('needs_human');
  }
});
