import { describe, expect, it } from 'vitest';
import { draftGoal, editGoal, link, map, tree, unlink } from '../../../server/areas/goals';
import type { Id } from '../../../server/kernel/ids';
import { register } from '../../../server/composition/goals/alignment';
import { world } from './world';

register();

describe('goal alignment', () => {
  it('counts restricted endpoints without exposing them and refuses cycles', async () => {
    const { steward, ana, mara, h1, units } = await world();
    const parent = await draftGoal(steward.user.ctx, { cycleId: h1.id, owner: { kind: 'organization' }, accountableRelationshipId: mara.relationshipId, definition: { title: 'Public goal' } });
    const child = await draftGoal(steward.user.ctx, { cycleId: h1.id, owner: { kind: 'org_unit', unitId: units.commercial.id }, accountableRelationshipId: steward.relationshipId, visibility: 'restricted', definition: { title: 'Restricted goal' } });
    const contribution = await link(steward.user.ctx, { goalId: child.id, targetGoalId: parent.id, kind: 'contributes_to', primary: true });
    await expect(link(steward.user.ctx, { goalId: parent.id, targetGoalId: child.id, kind: 'depends_on' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const seen = await tree(ana.user.ctx, { cycleId: h1.id });
    expect(seen.nodes).toMatchObject([{ id: parent.id, restrictedContributions: 1 }]);
    expect(JSON.stringify(seen)).not.toContain(child.id);
    const byUnit = await map(ana.user.ctx, { cycleId: h1.id });
    expect(byUnit.units.find(unit => unit.id === units.commercial.id)?.adoption).toBeNull();
    expect(byUnit.links).toEqual([]);
    await unlink(mara.user.ctx, { linkId: contribution.id, reason: 'New direction' });
    expect((await tree(ana.user.ctx, { cycleId: h1.id })).nodes).toMatchObject([{ restrictedContributions: 0 }]);
  });

  it('refuses person, narrower-audience, and circular goal sources', async () => {
    const { steward, ana, mara, h1, units } = await world();
    const as = steward.user.ctx;
    const draft = (title: string, sourceGoalId?: Id) => draftGoal(as, { cycleId: h1.id, owner: { kind: 'organization' }, accountableRelationshipId: mara.relationshipId, definition: definition(title, sourceGoalId) });
    const definition = (title: string, sourceGoalId?: Id) => ({ title, keyResults: sourceGoalId ? [{ title: 'Progress', kind: 'percentage' as const, source: 'goal' as const, sourceGoalId }] : [] });
    const individual = await draftGoal(ana.user.ctx, { cycleId: h1.id, owner: { kind: 'relationship', relationshipId: ana.relationshipId }, definition: { title: 'Individual', keyResults: [] } });
    const restricted = await draftGoal(as, { cycleId: h1.id, owner: { kind: 'org_unit', unitId: units.commercial.id }, accountableRelationshipId: steward.relationshipId, visibility: 'restricted', definition: { title: 'Restricted', keyResults: [] } });
    await expect(draft('Individual source', individual.id)).rejects.toMatchObject({ details: { rule: 'goal_source_person' } });
    await expect(draft('Narrower source', restricted.id)).rejects.toMatchObject({ details: { rule: 'goal_source_audience' } });
    const first = await draft('First');
    const second = await draft('Second', first.id);
    await expect(editGoal(as, { goalId: first.id, definition: definition('Circular', second.id) })).rejects.toMatchObject({ details: { rule: 'goal_source_cycle' } });
  });
});
