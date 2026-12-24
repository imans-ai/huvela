import { expect, it } from 'vitest';
import { cycleReviews, distributions, explanation, form, publishTemplate, refreshGoalsSnapshot, releaseReview, resultDocument, review, saveTemplateDraft, submitConclusion, submitForm } from '../../../server/areas/performance';
import { type GoalSnapshot, registerGoalsSource } from '../../../server/areas/performance/ports';
import { expectAuditEvent } from '../../support';
import { answersFor, days, definition180, en, formOf, launchedCycle, publishedTemplate, world } from './world';

it('publishes a goals template with the production port', async () => {
  const w = await world();
  const base = definition180(w.scaleId);
  const draft = await saveTemplateDraft(w.t.ctx, { code: 'goals-test', name: en('Goals'), definition: {
    ...base, sections: [...base.sections, { id: 'goals', instrument: 'goals', title: en('Goals'), scoring: 'attainment', weight: 2 }],
  } });
  await expect(publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version })).resolves.toMatchObject({ state: 'published' });
});

it('releases participation at five people only within the granted cycle scope', async () => {
  const w = await world();
  const members = [w.ana, w.bruno];
  for (const name of ['Cecilia', 'Daniel', 'Eva']) members.push(await w.member(name, { managerId: w.manager.relationshipId }));
  const templateId = await publishedTemplate(w);
  const cycleId = await launchedCycle(w, templateId, members.map(person => person.relationshipId));
  const scope = { kind: 'legal_entity' as const, id: w.legalEntityId };
  expect(await distributions(w.t.ctx, { cycleId, scope })).toMatchObject({ finalBands: [], participation: { eligible: 5, participated: 0 } });
  const [first] = await cycleReviews(w.t.ctx, { cycleId });
  const raterId = await formOf(w.manager, first!.id);
  const opened = await form(w.manager.user!.ctx, { raterId });
  await submitForm(w.manager.user!.ctx, { raterId, answers: answersFor(opened.form, 4) });
  expect(await distributions(w.t.ctx, { cycleId, scope })).toMatchObject({ participation: null });
  await expect(distributions(w.manager.user!.ctx, { cycleId, scope })).rejects.toMatchObject({ code: 'no_permission' });
});

it('freezes rated goals at opening, replaces untouched forms on HR refresh and refuses a started goal form', async () => {
  const w = await world();
  let snapshot: GoalSnapshot = {
    goals: [{ ref: 'measured', title: 'Reduce waste', attainment: 0.5, weight: null, final: false },
      { ref: 'unmeasured', title: 'Coach the team', attainment: null, weight: null, final: false }],
    context: [{ ref: 'unit', title: 'Plant output' }],
  };
  const unregister = registerGoalsSource({ async assessmentSnapshot(_ctx, input) {
    expect(input).toEqual({ relationshipId: w.ana.relationshipId, period: { from: days(-365), to: days(-1) } });
    return snapshot;
  } });
  try {
    const base = definition180(w.scaleId);
    const template = await publishedTemplate(w, 'rated-goals', { ...base, sections: [...base.sections, {
      id: 'goals', instrument: 'goals', title: en('Goals'), weight: 2,
      scale: { points: [1, 2, 3, 4, 5].map(p => ({ label: en(String(p)) })) },
    }] });
    const cycleId = await launchedCycle(w, template, [w.ana.relationshipId]);
    const rows = await cycleReviews(w.t.ctx, { cycleId });
    const reviewId = rows[0]!.id;
    const raterId = await formOf(w.ana, reviewId);
    const before = await form(w.ana.user!.ctx, { raterId });
    expect(before.goals?.snapshot).toEqual(snapshot);
    expect(before.form.sections.find(s => s.instrument === 'goals')?.items.map(item => item.goalRef)).toEqual(['measured']);
    const previous = snapshot;
    snapshot = { ...snapshot, goals: [{ ref: 'new', title: 'New goal', attainment: 1, weight: null, final: true }] };
    expect((await review(w.ana.user!.ctx, { reviewId })).goals?.snapshot).toEqual(previous);
    await expect(refreshGoalsSnapshot(w.ana.user!.ctx, { reviewId })).rejects.toMatchObject({ code: 'no_permission' });
    const view = await review(w.t.ctx, { reviewId });
    await expectAuditEvent(w.t, { action: 'performance.review.goals_refreshed' }, () => refreshGoalsSnapshot(w.t.ctx, { reviewId }, { expectedVersion: view.version }));
    await expect(refreshGoalsSnapshot(w.t.ctx, { reviewId }, { expectedVersion: view.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const refreshed = await form(w.ana.user!.ctx, { raterId });
    expect(refreshed.goals?.snapshot).toEqual(snapshot);
    expect(refreshed.form.sections.find(s => s.instrument === 'goals')?.items.map(item => item.goalRef)).toEqual(['new']);
    await submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(refreshed.form, 4) });
    await expect(refreshGoalsSnapshot(w.t.ctx, { reviewId })).rejects.toMatchObject({ details: { rule: 'goals_form_started' } });
    expect(await distributions(w.t.ctx, { cycleId, scope: { kind: 'organization' } })).toEqual({
      minimum: 5, finalBands: null, participation: null, feedback: { received: null, given: null },
    });
  }
  finally {
    unregister();
  }
});

it('uses attainment in the live Explanation and seals the same evidence with the result', async () => {
  const w = await world();
  const snapshot = { goals: [
    { ref: 'rated', title: 'Check the line', attainment: 0.5, weight: 0.25, final: true },
    { ref: 'not-measured', title: 'Coach the team', attainment: null, weight: 0.75, final: false },
  ], context: [] };
  const unregister = registerGoalsSource({
    async assessmentSnapshot() {
      return snapshot;
    },
  });
  try {
    const base = definition180(w.scaleId);
    const templateId = await publishedTemplate(w, 'attainment-goals', { ...base, sections: [...base.sections, {
      id: 'goals', instrument: 'goals', title: en('Goals'), scoring: 'attainment', weight: 3,
    }] });
    const cycleId = await launchedCycle(w, templateId, [w.ana.relationshipId]);
    const [row] = await cycleReviews(w.t.ctx, { cycleId });
    const reviewId = row!.id;
    for (const member of [w.ana, w.manager]) {
      const raterId = await formOf(member, reviewId);
      const opened = await form(member.user!.ctx, { raterId });
      await submitForm(member.user!.ctx, { raterId, answers: answersFor(opened.form, 4) });
    }
    expect((await explanation(w.manager.user!.ctx, { reviewId })).value).toBe('62.50');
    await refreshGoalsSnapshot(w.t.ctx, { reviewId });
    await submitConclusion(w.manager.user!.ctx, { reviewId, decidedRating: 'meets', summary: 'Good progress.' });
    await expect(refreshGoalsSnapshot(w.t.ctx, { reviewId })).rejects.toMatchObject({ details: { rule: 'goals_refresh_closed' } });
    await releaseReview(w.manager.user!.ctx, { reviewId });
    expect((await resultDocument(w.ana.user!.ctx, { reviewId })).content.goals).toEqual(snapshot);
  }
  finally {
    unregister();
  }
});
