import { expect, it } from 'vitest';
import { activateGoal, draftGoal, postUpdate } from '../../../server/areas/goals';
import type { GoalsSource } from '../../../server/areas/performance/ports';
import { goalsSourceAdapter } from '../../../server/composition/performance/goals';
import { newId } from '../../../server/kernel/ids';
import { day, definition, world } from '../goals/world';

for (const mode of ['fake', 'real'] as const) {
  it(`${mode} GoalsSource distinguishes owned results from unscored context`, async () => {
    const w = await world();
    const input = { relationshipId: w.ana.relationshipId, period: { from: w.q4.startsOn, to: w.q4.endsOn } };
    let measured = newId();
    let unmeasured = newId();
    let context = newId();
    const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
    const ctx = w.ana.user.ctx;
    if (mode === 'real') {
      const goal = await draftGoal(ctx, { cycleId: w.q4.id, owner, definition: definition('Reduce waste') });
      const active = await activateGoal(ctx, { goalId: goal.id });
      await postUpdate(ctx, { goalId: goal.id, asOf: day('2026-11-10'), readings: [{ keyResultId: active.keyResults[0]!.id, value: '2' }] });
      measured = goal.id;
      const pending = await draftGoal(ctx, { cycleId: w.q4.id, owner, definition: { title: 'Coach the team' } });
      await activateGoal(ctx, { goalId: pending.id });
      unmeasured = pending.id;
      const collective = await draftGoal(w.steward.user.ctx, {
        cycleId: w.q4.id, owner: { kind: 'organization' }, accountableRelationshipId: w.ana.relationshipId, definition: { title: 'Plant output' },
      });
      await activateGoal(w.steward.user.ctx, { goalId: collective.id });
      context = collective.id;
    }
    const expected = {
      goals: [{ ref: measured, title: 'Reduce waste', attainment: 1.5, weight: null, final: false },
        { ref: unmeasured, title: 'Coach the team', attainment: null, weight: null, final: false }],
      context: [{ ref: context, title: 'Plant output' }],
    };
    const fake: GoalsSource = {
      async assessmentSnapshot() {
        return expected;
      },
    };
    const result = await (mode === 'real' ? goalsSourceAdapter : fake).assessmentSnapshot(ctx, input);
    expect(result).toEqual({ ...expected, goals: expect.arrayContaining(expected.goals) });
    expect(result.goals).toHaveLength(2);
  });
}
