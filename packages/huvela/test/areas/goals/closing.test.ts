import { and, eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import {
  GOALS_REOPEN, activateGoal, briefFor, closeCycle, closingWorklist, draftGoal, postUpdate, reopenGoal, respondToAssessment, resultsFor, saveCycle, submitPlan, submitReview, submitSelfAssessment,
} from '../../../server/areas/goals';
import { accessLog } from '../../../server/kernel/audit/schema';
import { goalResults } from '../../../server/areas/compensation';
import { goalsSourceAdapter } from '../../../server/composition/performance/goals';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { TimeZone } from '../../../server/kernel/time';
import { expectAuditEvent, grantFor } from '../../support';
import { day, definition, world } from './world';

const consumer = definePeriodOwner({ owner: 'closing-test', reopenPermission: GOALS_REOPEN });
const self = {
  proposedOutcome: 'achieved' as const,
  note: { worked: 'A equipe reduziu as perdas.', didNotWork: 'Houve uma parada.', learned: 'Revisar a preparação.' },
  factors: [{ kind: 'external' as const, text: 'A entrega atrasou.' }],
};

it('hands over sealed results without turning a human outcome into a score, and reports reopening to consumers', async () => {
  const w = await world();
  const input = { cycleId: w.q4.id, owner: { kind: 'relationship' as const, relationshipId: w.ana.relationshipId } };
  const draft = await draftGoal(w.ana.user.ctx, { ...input, definition: definition('Reduzir perdas') });
  const goal = await activateGoal(w.ana.user.ctx, { goalId: draft.id });
  const query = { cycleId: w.q4.id, subject: { relationshipId: w.ana.relationshipId } };
  await postUpdate(w.ana.user.ctx, { goalId: goal.id, asOf: day('2026-11-10'), status: 'on_track', readings: [{ keyResultId: goal.keyResults[0]!.id, value: '2' }] });
  expect((await briefFor(w.mara.user.ctx, { relationshipId: w.ana.relationshipId, asOf: day('2026-11-09') })).map(item => item.goalId)).toEqual([goal.id]);
  expect(await resultsFor(w.ana.user.ctx, query)).toEqual([]);
  expect((await resultsFor(w.ana.user.ctx, { ...query, allowProvisional: true }))[0]?.goals).toMatchObject([{ final: false, attainment: 1.5, weight: null }]);
  expect(await w.t.db.select({ entryPoint: accessLog.entryPoint }).from(accessLog).where(and(
    eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.subjectKind, 'goal'), eq(accessLog.dataClass, 'performance'),
  ))).toEqual(
    expect.arrayContaining([{ entryPoint: 'goals.resultsFor' }, { entryPoint: 'goals.briefFor' }]),
  );
  await expect(submitReview(w.mara.user.ctx, { goalId: goal.id, outcome: 'missed', comment: 'Revisão.' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const pending = await expectAuditEvent(w.t, { action: 'goals.goal.self_assessed' }, () => submitSelfAssessment(w.ana.user.ctx, { goalId: goal.id, ...self }, { expectedVersion: goal.version }));
  await expect(submitReview(w.mara.user.ctx, { goalId: goal.id, outcome: 'missed', comment: 'Revisão.' }, { expectedVersion: goal.version })).rejects.toMatchObject({ code: 'version_conflict' });
  const reviewed = await submitReview(w.mara.user.ctx, { goalId: goal.id, outcome: 'partially_achieved', comment: 'Revisão.' }, { expectedVersion: pending.goalVersion });
  await respondToAssessment(w.ana.user.ctx, { goalId: goal.id, text: 'O atraso foi externo.' }, { expectedVersion: reviewed.goalVersion });
  const second = await draftGoal(w.ana.user.ctx, { ...input, definition: { title: 'Preparar treinamento' } });
  await activateGoal(w.ana.user.ctx, { goalId: second.id });
  expect(await closingWorklist(w.steward.user.ctx, { cycleId: w.q4.id })).toMatchObject({ rows: [{ id: second.id, assessment: 'self', pendingPlan: false }] });
  const closed = await closeCycle(w.steward.user.ctx, { cycleId: w.q4.id });
  const sealed = (await resultsFor(w.ana.user.ctx, query))[0]!.goals;
  expect(sealed).toEqual(expect.arrayContaining([
    expect.objectContaining({ goalId: goal.id, final: true, outcome: 'partially_achieved', contested: true, attainment: 1.5, managerAtClose: w.mara.relationshipId }),
    expect.objectContaining({ goalId: second.id, final: true, closure: 'administrative', outcome: null, attainment: null }),
  ]));
  const first = sealed.find(item => item.goalId === goal.id)!;
  const period = { from: w.q4.startsOn, to: w.q4.endsOn };
  const port = goalResults();
  if (port.status !== 'supported') throw new Error('Goals results adapter is not registered');
  const requested = { relationshipIds: [w.ana.relationshipId], period };
  expect((await port.port.goalResults(w.ana.user.ctx, requested)).get(w.ana.relationshipId)).toEqual(expect.arrayContaining([
    { ref: first.ref, final: true, attainment: 1.5 },
    { ref: sealed.find(item => item.goalId === second.id)!.ref, final: true, attainment: null },
  ]));
  expect((await port.port.goalResults(w.caio.user.ctx, requested)).get(w.ana.relationshipId)).toEqual([]);
  expect(await goalsSourceAdapter.assessmentSnapshot(w.ana.user.ctx, { relationshipId: w.ana.relationshipId, period })).toMatchObject({
    goals: expect.arrayContaining([{ ref: first.ref, title: first.title, weight: null, final: true, attainment: 1.5 }]),
  });
  expect(first).not.toHaveProperty('assessment');
  expect((await resultsFor(w.ana.user.ctx, { ...query, detail: 'full' }))[0]?.goals.find(item => item.goalId === goal.id)).toMatchObject({ assessment: { response: { text: 'O atraso foi externo.' } } });
  expect(await resultsFor(w.caio.user.ctx, { ...query, detail: 'full' })).toEqual([]);
  expect(closed.lock.pins.length).toBeGreaterThan(0);
  await consumer.lock(w.t.ctx, { kind: 'award', from: w.q4.startsOn, to: day('2027-01-01'), artifact: { kind: 'award', id: goal.id }, uses: [], watches: [first.watch] });
  const reopener = await w.person('Beatriz Revisora', { permissions: [GOALS_REOPEN] });
  await expect(reopenGoal(reopener.user.ctx, { goalId: goal.id, reason: 'Conferência adicional.' })).rejects.toMatchObject({ code: 'no_access' });
  await grantFor(w.t, reopener.user, { capabilities: [GOALS_REOPEN], dataClasses: ['performance'] });
  const reopened = await reopenGoal(reopener.user.ctx, { goalId: goal.id, reason: 'Conferência adicional.' });
  expect(reopened).toMatchObject({ watched: true, result: { final: false, version: first.version + 1 } });
  expect((await consumer.impacts(w.t.ctx))).toMatchObject([{ stream: 'goals.result', subjectId: w.ana.relationshipId }]);
  expect((await resultsFor(w.ana.user.ctx, query))[0]?.goals.map(item => item.goalId)).toEqual([second.id]);
  await postUpdate(w.ana.user.ctx, { goalId: goal.id, asOf: day('2026-11-12'), readings: [{ keyResultId: goal.keyResults[0]!.id, value: '6' }] });
  const reassessed = await submitSelfAssessment(w.ana.user.ctx, { goalId: goal.id, ...self });
  await submitReview(w.mara.user.ctx, { goalId: goal.id, outcome: 'missed', comment: 'Leitura conferida.' }, { expectedVersion: reassessed.goalVersion });
  expect((await resultsFor(w.ana.user.ctx, query))[0]?.goals.find(item => item.goalId === goal.id)).toMatchObject({ final: true, attainment: 0.5, outcome: 'missed', contested: false });
});

it('keeps unmeasured weighted goals out of the denominator and seals a self-only outcome', async () => {
  const w = await world();
  const cycle = await saveCycle(w.steward.user.ctx, {
    code: 'weighted-q4', name: 'Ciclo ponderado', startsOn: w.q4.startsOn, endsOn: w.q4.endsOn,
    planLockOn: w.q4.planLockOn, closingOpensOn: w.q4.closingOpensOn,
    timeZone: TimeZone.parse('America/Sao_Paulo'), scope: { kind: 'organization' },
    settings: { goalWeights: true, secondAssessment: 'optional' },
  });
  const input = { cycleId: cycle.id, owner: { kind: 'relationship' as const, relationshipId: w.ana.relationshipId } };
  const measured = await draftGoal(w.ana.user.ctx, { ...input, definition: { ...definition('Reduzir refugo'), weight: '0.4' } });
  const unmeasured = await draftGoal(w.ana.user.ctx, { ...input, definition: { title: 'Ouvir a equipe', weight: '0.6' } });
  await submitPlan(w.ana.user.ctx, { planId: measured.plan!.id });
  await postUpdate(w.ana.user.ctx, { goalId: measured.id, asOf: day('2026-11-10'), readings: [{ keyResultId: measured.keyResults[0]!.id, value: '5' }] });
  await submitSelfAssessment(w.ana.user.ctx, { goalId: measured.id, ...self });
  await submitSelfAssessment(w.ana.user.ctx, { goalId: unmeasured.id, ...self });
  await closeCycle(w.steward.user.ctx, { cycleId: cycle.id });
  const results = await resultsFor(w.ana.user.ctx, { subject: { relationshipId: w.ana.relationshipId }, period: { from: w.q4.startsOn, to: w.q4.endsOn } });
  expect(results).toMatchObject([{ cycle: { id: cycle.id }, overall: { measuredWeight: 0.4, complete: false } }]);
  expect(results[0]?.overall?.value).toBeCloseTo(0.75);
  expect(results[0]!.goals).toEqual(expect.arrayContaining([
    expect.objectContaining({ weight: 0.4, attainment: 0.75, closure: 'self_only', final: true }),
    expect.objectContaining({ weight: 0.6, attainment: null, closure: 'self_only', final: true }),
  ]));
});
