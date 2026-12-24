import { expect, it } from 'vitest';
import { activateGoal, draftGoal, draftGoals, findGoal, goal, goalSettings, myGoals, saveCycle, saveGoalSettings, saveTemplate, tree } from '../../../server/areas/goals';
import { register } from '../../../server/composition/goals/alignment';
import { defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { expectAuditEvent } from '../../support';
import { world } from './world';

register();

it('applies saved defaults only when a new cycle is created', async () => {
  const w = await world();
  await expect(goalSettings(w.ana.user.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  const input = { minimumGroupSize: 7, cycleDefaults: { updateCadence: 'weekly' as const, graceDays: 4 } };
  const saved = await expectAuditEvent(w.t, { action: 'goals.settings.saved' }, () => saveGoalSettings(w.t.ctx, input, { expectedVersion: 0 }));
  expect(saved).toMatchObject({ ...input, version: 1 });
  await expect(saveGoalSettings(w.t.ctx, input, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  const dates = { startsOn: w.h1.startsOn, endsOn: w.h1.endsOn, planLockOn: w.h1.planLockOn, closingOpensOn: w.h1.closingOpensOn };
  const cycle = { ...dates, name: 'Default settings test', timeZone: w.h1.timeZone, scope: { kind: 'organization' as const } };
  expect(await saveCycle(w.t.ctx, { ...cycle, code: 'defaults' })).toMatchObject({ settings: input.cycleDefaults });
  expect(await saveCycle(w.t.ctx, { ...cycle, id: w.h1.id, code: w.h1.code })).toMatchObject({ settings: w.h1.settings });
});

it('pins a template version and drafts independent goals for five reports atomically', async () => {
  const w = await world();
  const reports = [w.ana];
  for (const name of ['Ivo', 'Noa', 'Lia', 'Rui']) reports.push(await w.person(name, { managerId: w.mara.relationshipId }));
  const input = { title: 'Improve the process', keyResults: [{ title: 'Scrap rate', kind: 'percentage' as const, direction: 'decrease' as const }] };
  await expect(saveTemplate(w.mara.user.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
  const template = await expectAuditEvent(w.t, { action: 'goals.template.saved' }, () => saveTemplate(w.t.ctx, input));
  const batch = { from: { templateId: template.id }, cycleId: w.h1.id, owners: reports.map(p => ({ kind: 'relationship' as const, relationshipId: p.relationshipId })) };
  const batchId = await expectAuditEvent(w.t, { action: 'goals.batch.drafted' }, () => draftGoals(w.mara.user.ctx, batch, { idempotencyKey: 'five-reports' }));
  await saveTemplate(w.t.ctx, { ...input, id: template.id, title: 'New version' }, { expectedVersion: template.version });
  await expect(saveTemplate(w.t.ctx, { ...input, id: template.id }, { expectedVersion: template.version })).rejects.toMatchObject({ code: 'version_conflict' });
  expect(await draftGoals(w.mara.user.ctx, batch, { idempotencyKey: 'five-reports' })).toBe(batchId);
  const ids = new Set<Id>();
  for (const report of reports) {
    const { owned } = await myGoals(report.user.ctx, { cycleId: w.h1.id });
    expect(owned).toMatchObject([{ title: input.title, state: 'draft' }]);
    expect(await goal(report.user.ctx, { goalId: owned[0]!.id })).toMatchObject({ setBy: 'manager' });
    ids.add(owned[0]!.id);
  }
  expect(ids.size).toBe(5);
  await expect(activateGoal(w.ana.user.ctx, { goalId: [...ids][0]! })).rejects.toMatchObject({ code: 'invalid_input' });
});

it('distinguishes a child, an independent copy and a successor', async () => {
  const w = await world();
  const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
  const parent = await draftGoal(w.steward.user.ctx, {
    cycleId: w.h1.id, owner: { kind: 'organization' }, accountableRelationshipId: w.mara.relationshipId,
    definition: { title: 'A shared objective', keyResults: [{ title: 'Confirm the change', kind: 'binary' }] },
  });
  const inspect = defineQuery('test.goalBatchProvenance', (ctx, id: Id) => findGoal(ctx, id));
  const made = new Map<string, Id>();
  for (const as of ['child', 'copy', 'successor'] as const) {
    const batchId = await draftGoals(w.mara.user.ctx, { cycleId: w.h1.id, owners: [owner], from: { goalId: parent.id, as } });
    const { owned } = await myGoals(w.ana.user.ctx, { cycleId: w.h1.id });
    const draft = owned.find(({ id }) => ![...made.values()].includes(id))!;
    made.set(as, draft.id);
    expect(await inspect(w.t.ctx, draft.id)).toMatchObject({ batchId, predecessorGoalId: as === 'successor' ? parent.id : null });
    const detail = await goal(w.ana.user.ctx, { goalId: draft.id });
    expect(detail.keyResults[0]!.id).not.toBe(parent.keyResults[0]!.id);
  }
  const aligned = await tree(w.mara.user.ctx, { goalId: parent.id });
  expect(aligned.nodes.map(({ id }) => id)).toContain(made.get('child'));
  expect(aligned.nodes.map(({ id }) => id)).not.toContain(made.get('copy'));
});
