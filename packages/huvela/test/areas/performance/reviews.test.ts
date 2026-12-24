/**
 * The spine of the `performance` area through its entry point (build order item 2): publishing a
 * template, previewing and launching a calendar cycle, drafts and submission of the self and
 * manager forms, a returned form, the Conclusion and its second-level approval, release with the
 * Result Document and the Competency Assessments, acknowledgement, history, typed errors and audit
 * events.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { standingHistory } from '../../../server/areas/competencies';
import { performanceSignal } from '../../../server/areas/compensation';
import { promotionResults } from '../../../server/areas/career/ports';
import { hideMine, recognise } from '../../../server/areas/recognition';
import {
  acknowledgeResult, cycleReviews, declineAcknowledgement, explanation, form, history, launchCycle, myReviews, myWork, previewPopulation, publishTemplate, recompute,
  amendResult, contestResult, decideContest, performanceResults, releasedResults, resultDocument, recordUse, releaseReview, reopenSubmission, returnSubmission, review, saveAnswers, saveCycleDraft, saveTemplateDraft, submitConclusion, submitForm, teamReviews,
  template,
} from '../../../server/areas/performance';
import { performanceRatingScale, performanceTemplateVersion } from '../../../server/areas/performance/templates/schema';
import { performanceConclusion, performanceResultVersion } from '../../../server/areas/performance/reviews/schema';
import { caseState, decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { type Id, newId } from '../../../server/kernel/ids';
import { Instant, TimeZone, today } from '../../../server/kernel/time';
import { accessAdministrator, auditEventsOf, expectAuditEvent, expectImmutable, grantFor } from '../../support';
import { describePerformanceResultsContract } from './results-contract';
import {
  TODAY, type World, answersFor, days, definition180, en, formOf, launchedCycle, publishedTemplate, world,
} from './world';

/** Launches the 180 template over Ana and Bruno and returns Ana's review id. */
async function running(w: World, definition = definition180(w.scaleId)) {
  const versionId = await publishedTemplate(w, `annual-${Math.random().toString(36).slice(2, 8)}`, definition);
  const cycleId = await launchedCycle(w, versionId, [w.ana.relationshipId, w.bruno.relationshipId]);
  const reviews = await cycleReviews(w.t.ctx, { cycleId });
  const ana = reviews.find(entry => entry.personId === w.ana.personId)!;
  const bruno = reviews.find(entry => entry.personId === w.bruno.personId)!;
  return { cycleId, versionId, anaReviewId: ana.id, brunoReviewId: bruno.id };
}

/** Ana and her manager both send their forms; the review is then concluding. */
async function bothAnswered(w: World, reviewId: Id, managerPoint = 4) {
  const selfRater = await formOf(w.ana, reviewId);
  const selfForm = await form(w.ana.user!.ctx, { raterId: selfRater });
  await submitForm(w.ana.user!.ctx, { raterId: selfRater, answers: answersFor(selfForm.form, 3) });
  const managerRater = await formOf(w.manager, reviewId);
  const managerForm = await form(w.manager.user!.ctx, { raterId: managerRater });
  const sent = await submitForm(w.manager.user!.ctx, { raterId: managerRater, answers: answersFor(managerForm.form, managerPoint) });
  return { selfRater, managerRater, sent };
}

async function concluded(w: World, reviewId: Id, decidedRating = 'meets', justification: string | null = null) {
  const view = await review(w.manager.user!.ctx, { reviewId });
  return submitConclusion(w.manager.user!.ctx, { reviewId, summary: 'A steady year with clear results.', decidedRating, justification }, { expectedVersion: view.version });
}

describePerformanceResultsContract(performanceResults, async () => {
  const w = await world();
  await grantFor(w.t, w.t, { capabilities: ['huvela.performance.results_read'] });
  const { anaReviewId: reviewId } = await running(w);
  await bothAnswered(w, reviewId);
  await concluded(w, reviewId);
  const released = await releaseReview(w.manager.user!.ctx, { reviewId });
  return {
    ctx: w.t.ctx, asOf: w.clock.now(), releasedRelationship: w.ana.relationshipId, unreleasedRelationship: w.bruno.relationshipId,
    openContest: async () => { await contestResult(w.ana.user!.ctx, { reviewId, ground: 'other', text: 'Please review the record.' }); },
    use: { resultVersionId: released.resultVersionId, consumer: 'career', purpose: 'promotion', reference: { kind: 'nomination', id: reviewId } },
  };
});

describe('released results and contests', () => {
  it('flags an open contest and preserves the original document after correction', async () => {
    const w = await world();
    await grantFor(w.t, w.t, { capabilities: ['huvela.performance.results_read', 'huvela.performance.results_amend'] });
    const decider = await w.member('Independent reviewer', { permissions: ['huvela.performance.contest_decide'] });
    const admin = await accessAdministrator(w.t);
    const profile = (await listProfiles(admin.ctx, {})).find(entry => entry.key === 'hr_generalist')!;
    for (const member of [decider, w.manager]) {
      await grantAccess(admin.ctx, { userId: member.user!.session.user.id, profileId: profile.id, legalEntityIds: null, reason: 'Test independent routing' });
    }
    const { anaReviewId: reviewId } = await running(w);
    const consumer = { relationshipIds: [w.ana.relationshipId], asOf: w.clock.now() };
    expect((await releasedResults(w.t.ctx, consumer)).get(w.ana.relationshipId)).toBeNull();
    await bothAnswered(w, reviewId);
    await concluded(w, reviewId);
    const view = await review(w.manager.user!.ctx, { reviewId });
    const released = await releaseReview(w.manager.user!.ctx, { reviewId }, { expectedVersion: view.version });
    const original = await resultDocument(w.ana.user!.ctx, { reviewId });
    expect((await releasedResults(w.t.ctx, consumer)).get(w.ana.relationshipId)).toMatchObject({ contested: false, band: { code: 'meets' } });
    const use = { resultVersionId: released.resultVersionId, consumer: 'compensation', purpose: 'pay_review', reference: { kind: 'compensation_proposal', id: reviewId } };
    await expectAuditEvent(w.t, { action: 'performance.result.used' }, () => recordUse(w.t.ctx, use));
    expect(await recordUse(w.t.ctx, use)).toMatchObject({ recorded: false });
    await recordUse(w.t.ctx, { ...use, consumer: 'career' });
    const contest = { reviewId, ground: 'missing_evidence' as const, text: 'The delivery record was missing.' };
    w.clock.set(Instant.parse(`${days(16)}T12:00:00.000Z`));
    await expect(contestResult(w.ana.user!.ctx, contest)).rejects.toMatchObject({ details: { rule: 'contest_window_closed' } });
    w.clock.set(Instant.parse(`${days(2)}T12:00:00.000Z`));
    const opened = await expectAuditEvent(w.t, { action: 'performance.contest.opened' }, () => contestResult(w.ana.user!.ctx, contest));
    await expect(decideCase(w.manager.user!.ctx, { caseId: opened.caseId, outcome: 'approved', comment: 'Agreed' })).rejects.toMatchObject({ code: 'no_access' });
    expect((await releasedResults(w.t.ctx, consumer)).get(w.ana.relationshipId)).toMatchObject({ contested: true });
    const signal = performanceSignal();
    if (signal.status !== 'supported') throw new Error('Performance signal adapter is not registered');
    const date = today(w.clock, TimeZone.utc);
    expect((await signal.port.releasedResults(w.t.ctx, { relationshipIds: consumer.relationshipIds, asOf: date })).get(w.ana.relationshipId))
      .toMatchObject({ contested: true, band: { code: 'meets' }, resultVersionId: released.resultVersionId });
    const nomination = promotionResults();
    if (!nomination) throw new Error('Promotion results adapter is not registered');
    expect(await nomination.check(w.t.ctx, { relationshipId: w.ana.relationshipId, targetJobId: reviewId, date, minimum: 'meets' }))
      .toEqual({ state: 'unknown', contested: true, resultId: released.resultVersionId });
    const amendment = { reviewId, reason: 'data_error' as const, changes: { summary: 'The delivery record was checked.' } };
    await expect(amendResult(w.t.ctx, amendment)).rejects.toMatchObject({ details: { rule: 'contest_open' } });
    await expectAuditEvent(w.t, { action: 'performance.contest.decided' }, () => decideContest(decider.user!.ctx, {
      caseId: opened.caseId, reasoning: 'The delivery record supports a higher rating.', changes: { finalRating: 'exceeds' },
    }));
    const newer = await releasedResults(w.t.ctx, { ...consumer, asOf: w.clock.now() });
    expect(newer.get(w.ana.relationshipId)).toMatchObject({ contested: false, source: 'amended', band: { code: 'exceeds' } });
    const [event] = await w.t.db.select().from(outboxEvent).where(and(eq(outboxEvent.type, 'performance.result.superseded.v1'), eq(outboxEvent.subjectId, reviewId)));
    expect(event?.data).toMatchObject({ previousVersionId: released.resultVersionId, newVersionId: newer.get(w.ana.relationshipId)?.resultVersionId, consumers: ['career', 'compensation'] });
    await expectAuditEvent(w.t, { action: 'performance.result.amended' }, () => amendResult(w.t.ctx, amendment));
    expect(await resultDocument(w.ana.user!.ctx, { reviewId })).toMatchObject({ number: 3, content: { conclusion: { summary: amendment.changes.summary } } });
    expect(await resultDocument(w.ana.user!.ctx, { reviewId, version: 1 })).toEqual(original);
    const reassessment = await contestResult(w.ana.user!.ctx, contest);
    await decideContest(decider.user!.ctx, { caseId: reassessment.caseId, reasoning: 'Fresh evidence is needed.', reassess: true });
    const reread = await review(w.ana.user!.ctx, { reviewId });
    const newReviewId = reread.resultActions?.latestContest?.reassessmentReviewId;
    expect(newReviewId).toBeTruthy();
    expect((await review(w.ana.user!.ctx, { reviewId: newReviewId! })).cycle.period).toEqual(reread.cycle.period);
    expect((await releasedResults(w.t.ctx, { ...consumer, asOf: w.clock.now() })).get(w.ana.relationshipId)?.band?.code).toBe('exceeds');
    await bothAnswered(w, newReviewId!);
    await concluded(w, newReviewId!);
    w.clock.set(Instant.parse(`${days(32)}T12:00:00.000Z`));
    const replacement = await releaseReview(w.manager.user!.ctx, { reviewId: newReviewId! });
    expect((await releasedResults(w.t.ctx, { ...consumer, asOf: w.clock.now() })).get(w.ana.relationshipId)?.resultVersionId).toBe(replacement.resultVersionId);
  });
});

describe('templates and Rating Scales', () => {
  it('publishes a template as an immutable version, and refuses an incomplete draft with its problems', async () => {
    const w = await world();
    const draft = await expectAuditEvent(w.t, { action: 'performance.template.created' }, () => saveTemplateDraft(w.t.ctx, {
      code: 'annual',
      name: en('Annual review'),
      definition: definition180(w.scaleId, { ratingScaleId: null }),
    }));
    expect(draft.problems.map(problem => problem.message)).toEqual(['rating_scale_required']);
    await expect(publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'template_incomplete', problems: [{ message: 'rating_scale_required' }] } });
    const fixed = await saveTemplateDraft(w.t.ctx, { templateId: draft.id, code: 'annual', name: en('Annual review'), definition: definition180(w.scaleId) }, { expectedVersion: draft.version });
    const published = await expectAuditEvent(w.t, { action: 'performance.template.published' }, () => publishTemplate(w.t.ctx, { templateId: fixed.id }, { expectedVersion: fixed.version }));
    expect(published).toMatchObject({ state: 'published', unpublishedChanges: false, current: { number: 1, developmentOnly: false, ratingScale: { family: 'performance-test' } } });
    await expect(publishTemplate(w.t.ctx, { templateId: fixed.id }, { expectedVersion: published.version })).rejects.toMatchObject({ details: { rule: 'nothing_to_publish' } });
    await expect(saveTemplateDraft(w.t.ctx, { templateId: draft.id, code: 'annual', name: en('x'), definition: definition180(w.scaleId) }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await expect(saveTemplateDraft(w.t.ctx, { code: 'bad', name: en('x'), definition: { relations: [] } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'definition_invalid' } });
    expect((await template(w.t.ctx, { templateId: draft.id })).versions).toHaveLength(1);
    await expectImmutable(w.t, performanceTemplateVersion);
    await expectImmutable(w.t, performanceRatingScale);
  });
});

describe('a calendar cycle', () => {
  it('previews its population with reasons and launches it, refusing a population that changed', async () => {
    const w = await world();
    const versionId = await publishedTemplate(w);
    const rule = { predicates: [{ kind: 'legal_entity', values: [w.legalEntityId] }], exclude: [w.hr.relationshipId] };
    const draft = await expectAuditEvent(w.t, { action: 'performance.cycle.created' }, () => saveCycleDraft(w.t.ctx, {
      name: 'Annual review 2026',
      templateVersionId: versionId,
      period: { from: days(-365), to: days(-1) },
      referenceDate: TODAY,
      schedule: { answeringDue: days(10), conclusionDue: days(20), releaseFrom: TODAY, releaseUntil: days(40) },
      rule,
    }));
    expect(draft.schedule.answeringCutoff).toBe(days(17));
    const preview = await previewPopulation(w.t.ctx, { rule, referenceDate: TODAY });
    expect(preview.counts).toMatchObject({ included: 4, excluded: 1, noUserAccount: 1 });
    expect(preview.excluded[0]).toMatchObject({ personId: w.hr.personId, reason: 'excluded' });
    expect(preview.included.find(entry => entry.personId === w.bruno.personId)?.warnings).toEqual(['no_user_account']);
    expect(preview.included.find(entry => entry.personId === w.chief.personId)?.warnings).toEqual(['no_reviewing_manager']);

    await expect(launchCycle(w.t.ctx, { cycleId: draft.id, previewHash: 'stale' }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'population_changed' } });
    const launched = await expectAuditEvent(w.t, { action: 'performance.cycle.launched' }, () => launchCycle(w.t.ctx, { cycleId: draft.id, previewHash: preview.hash }, { expectedVersion: draft.version }));
    expect(launched).toMatchObject({ state: 'running', total: 4, counts: { collecting: 4 } });
    const reviews = await cycleReviews(w.t.ctx, { cycleId: draft.id });
    expect(reviews.find(entry => entry.personId === w.bruno.personId)).toMatchObject({ selfState: 'not_available', managerState: 'invited' });
    expect(reviews.find(entry => entry.personId === w.chief.personId)).toMatchObject({ managerState: null, flags: ['no_reviewing_manager'] });
    await expect(saveCycleDraft(w.t.ctx, { name: draft.name, templateVersionId: versionId, period: draft.period, referenceDate: TODAY, cycleId: draft.id, schedule: draft.schedule, rule }, { expectedVersion: launched.version }))
      .rejects.toMatchObject({ details: { rule: 'cycle_not_draft' } });
  });

  it('refuses dates out of order', async () => {
    const w = await world();
    const versionId = await publishedTemplate(w);
    await expect(saveCycleDraft(w.t.ctx, {
      name: 'Bad',
      templateVersionId: versionId,
      period: { from: days(-10), to: days(-1) },
      referenceDate: TODAY,
      schedule: { answeringDue: days(10), conclusionDue: days(5), releaseFrom: days(12), releaseUntil: days(40) },
    })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'conclusion_before_answering' } });
  });
});

describe('answering the forms', () => {
  it('resumes and submits selected Recognition references, and stops showing a hidden Recognition', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    const author = await w.member('Colega', { permissions: ['huvela.recognition.use'] });
    const worker = w.ana.user!;
    const now = w.clock.now();
    w.clock.set(Instant.parse(`${days(-1)}T12:00:00Z`));
    const recognition = await recognise(author.user!.ctx, { recipientIds: [w.ana.personId], audience: 'private', message: 'Obrigada por ajudar nossa equipe com a entrega.' });
    w.clock.set(now);
    const raterId = await formOf(w.ana, anaReviewId);
    const opened = await form(worker.ctx, { raterId });
    expect(opened.recognitions.map(item => item.id)).toEqual([recognition.id]);
    const answers = answersFor(opened.form, 4);
    await expect(saveAnswers(worker.ctx, { raterId, answers, expectedVersion: 0, recognitionIds: [newId()] }))
      .rejects.toMatchObject({ details: { rule: 'recognition_not_available' } });
    await saveAnswers(worker.ctx, { raterId, answers, expectedVersion: 0, recognitionIds: [recognition.id, recognition.id] });
    expect((await form(worker.ctx, { raterId })).selectedRecognitionIds).toEqual([recognition.id]);
    await submitForm(worker.ctx, { raterId, answers, recognitionIds: [recognition.id] });
    expect((await form(worker.ctx, { raterId })).selectedRecognitionIds).toEqual([recognition.id]);
    await hideMine(worker.ctx, { id: recognition.id }, { expectedVersion: recognition.version });
    expect(await form(worker.ctx, { raterId })).toMatchObject({ recognitions: [], selectedRecognitionIds: [] });
  });

  it('saves a draft that resumes, submits once, and closes the input when every rater is done', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    const work = await myWork(w.ana.user!.ctx, {});
    expect(work).toMatchObject([{ kind: 'form', relation: 'self', self: true, reviewId: anaReviewId, due: days(10) }]);
    const raterId = work[0]!.raterId!;
    const opened = await form(w.ana.user!.ctx, { raterId });
    expect(opened).toMatchObject({ relation: 'self', state: 'invited', editable: true, draft: null, cutoff: days(17) });
    expect(opened.form.sections.map(entry => entry.id)).toEqual(['results', 'skills']);
    expect(opened.form.sections[1]?.items[0]).toMatchObject({ competency: { expectedLevel: 3 }, points: expect.arrayContaining([expect.objectContaining({ value: 1 })]) });

    const saved = await expectAuditEvent(w.t, { action: 'performance.rater.started' }, () => saveAnswers(w.ana.user!.ctx, { raterId, answers: { results__delivery: 4 }, expectedVersion: 0 }));
    expect(saved.draftVersion).toBe(1);
    await expect(saveAnswers(w.ana.user!.ctx, { raterId, answers: { results__delivery: 5 }, expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await form(w.ana.user!.ctx, { raterId })).draft).toEqual({ answers: { results__delivery: 4 }, version: 1 });

    await expect(submitForm(w.ana.user!.ctx, { raterId, answers: { results__delivery: 1 } })).rejects.toMatchObject({ code: 'invalid_input' });
    const sent = await expectAuditEvent(w.t, { action: 'performance.form.submitted' }, () => submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(opened.form, 4) }));
    expect(sent).toEqual({ raterId, state: 'submitted', reviewState: 'collecting' });
    await expect(submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(opened.form, 4) })).rejects.toMatchObject({ details: { rule: 'form_not_open' } });

    const managerRater = await formOf(w.manager, anaReviewId);
    const managerForm = await form(w.manager.user!.ctx, { raterId: managerRater });
    expect(managerForm).toMatchObject({ relation: 'manager', reviewee: 'Ana Avaliada' });
    const done = await expectAuditEvent(w.t, { action: 'performance.review.input_closed' }, () => submitForm(w.manager.user!.ctx, { raterId: managerRater, answers: answersFor(managerForm.form, 4) }));
    expect(done.reviewState).toBe('concluding');
  });

  it('lets the author reopen while collecting, and HR return a submission with a reason, voiding the Conclusion', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    const raterId = await formOf(w.ana, anaReviewId);
    const opened = await form(w.ana.user!.ctx, { raterId });
    await submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(opened.form, 3) });
    await expectAuditEvent(w.t, { action: 'performance.form.reopened' }, () => reopenSubmission(w.ana.user!.ctx, { raterId }));
    expect((await form(w.ana.user!.ctx, { raterId })).draft?.answers).toMatchObject({ results__delivery: 3 });
    await submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(opened.form, 3) });
    const managerRater = await formOf(w.manager, anaReviewId);
    await submitForm(w.manager.user!.ctx, { raterId: managerRater, answers: answersFor((await form(w.manager.user!.ctx, { raterId: managerRater })).form, 4) });
    await concluded(w, anaReviewId);
    expect((await review(w.manager.user!.ctx, { reviewId: anaReviewId })).state).toBe('ready');

    const rater = (await review(w.hr.user!.ctx, { reviewId: anaReviewId })).raters!.find(entry => entry.relation === 'self')!;
    await expect(returnSubmission(w.hr.user!.ctx, { raterId: rater.id, reason: ' ' }, { expectedVersion: 99 })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    const current = (await form(w.ana.user!.ctx, { raterId })).version;
    await expect(returnSubmission(w.ana.user!.ctx, { raterId: rater.id, reason: 'x' }, { expectedVersion: current })).rejects.toMatchObject({ code: 'no_permission' });
    const returned = await expectAuditEvent(w.t, { action: 'performance.form.returned', reason: 'Please add an example' }, () => returnSubmission(w.hr.user!.ctx, { raterId: rater.id, reason: 'Please add an example' }, { expectedVersion: current }));
    expect(returned.reviewState).toBe('collecting');
    const back = await form(w.ana.user!.ctx, { raterId });
    expect(back).toMatchObject({ state: 'in_progress', returnedReason: 'Please add an example', editable: true });
    const after = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(after).toMatchObject({ state: 'collecting', conclusion: null, conclusionState: 'none' });
    await submitForm(w.ana.user!.ctx, { raterId, answers: answersFor(back.form, 5) });
    expect((await review(w.manager.user!.ctx, { reviewId: anaReviewId })).state).toBe('concluding');
  });

  it('refuses answers after the cutoff in the cycle\'s zone', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    const raterId = await formOf(w.ana, anaReviewId);
    w.clock.set(Instant.parse(`${days(18)}T12:00:00.000Z`));
    expect((await form(w.ana.user!.ctx, { raterId })).editable).toBe(false);
    await expect(saveAnswers(w.ana.user!.ctx, { raterId, answers: {}, expectedVersion: 0 })).rejects.toMatchObject({ details: { rule: 'cutoff_passed' } });
  });
});

describe('the Conclusion', () => {
  it('shows the Reviewing Manager the input and the suggestion, and asks a justification when the decision differs', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    await bothAnswered(w, anaReviewId, 4);
    const view = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(view.role).toBe('reviewing_manager');
    expect(view.parts).toEqual(expect.arrayContaining(['self_answers', 'manager_answers', 'computed', 'conclusion_form']));
    // Manager: 4 of 1–5 on two items and on the competency: 0.75 everywhere.
    expect(view.computed).toEqual({ value: '75.00', suggested: { code: 'meets', name: en('Meets expectations') } });
    expect(view.selfAnswers?.answers).toMatchObject({ results__delivery: 3 });
    const own = await review(w.ana.user!.ctx, { reviewId: anaReviewId });
    expect(own.parts).toEqual(['stage', 'own_form']);
    expect(own.computed).toBeNull();
    expect(JSON.stringify(own)).not.toContain('75.00');

    await expect(submitConclusion(w.manager.user!.ctx, { reviewId: anaReviewId, summary: 'Good', decidedRating: 'exceeds' }, { expectedVersion: view.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'justification_required' } });
    await expect(submitConclusion(w.manager.user!.ctx, { reviewId: anaReviewId, summary: 'Good', decidedRating: 'nope' }, { expectedVersion: view.version }))
      .rejects.toMatchObject({ details: { rule: 'rating_required' } });
    await expect(submitConclusion(w.ana.user!.ctx, { reviewId: anaReviewId, summary: 'Mine', decidedRating: 'exceeds' }, { expectedVersion: view.version }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_reviewing_manager' } });
    const done = await expectAuditEvent(w.t, { action: 'performance.conclusion.submitted' }, () => submitConclusion(w.manager.user!.ctx, {
      reviewId: anaReviewId,
      summary: 'Beyond the agreed goals in the second half.',
      decidedRating: 'exceeds',
      justification: 'Led the plant migration alone.',
    }, { expectedVersion: view.version }));
    expect(done).toMatchObject({ state: 'ready', conclusionState: 'approved', ratingOutcome: 'rated', revision: 1 });
    await expectImmutable(w.t, performanceConclusion);

    const why = await explanation(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(recompute(why)).toBe('75.00');
    await expect(explanation(w.ana.user!.ctx, { reviewId: anaReviewId })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a Conclusion without the manager\'s answers, and takes no rating on a development-only template', async () => {
    const w = await world();
    const developmentOnly = definition180(w.scaleId);
    const { anaReviewId } = await running(w, { ...developmentOnly, ratingScaleId: null, sections: developmentOnly.sections.filter(entry => entry.instrument !== 'overall') });
    const view = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    await expect(submitConclusion(w.manager.user!.ctx, { reviewId: anaReviewId, summary: 'x' }, { expectedVersion: view.version })).rejects.toMatchObject({ details: { rule: 'review_not_concluding' } });
    await bothAnswered(w, anaReviewId);
    const concluding = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(concluding.computed).toBeNull();
    await expect(submitConclusion(w.manager.user!.ctx, { reviewId: anaReviewId, summary: 'x', decidedRating: 'meets' }, { expectedVersion: concluding.version }))
      .rejects.toMatchObject({ details: { rule: 'rating_not_taken' } });
    const done = await submitConclusion(w.manager.user!.ctx, { reviewId: anaReviewId, summary: 'Growing well.' }, { expectedVersion: concluding.version });
    expect(done).toMatchObject({ state: 'ready', ratingOutcome: 'not_applicable' });
  });

  it('goes to the Reviewing Manager\'s manager when the template asks for approval, and back when returned', async () => {
    const w = await world();
    const { anaReviewId } = await running(w, definition180(w.scaleId, { conclusionApproval: true }));
    await bothAnswered(w, anaReviewId);
    const first = await concluded(w, anaReviewId);
    expect(first).toMatchObject({ state: 'concluding', conclusionState: 'awaiting_approval' });
    const [conclusion] = await w.t.db.select().from(performanceConclusion).where(eq(performanceConclusion.reviewId, anaReviewId));
    const caseId = conclusion!.approvalCaseId!;
    await expect(decideCase(w.manager.user!.ctx, { caseId, outcome: 'approved' })).rejects.toBeTruthy();
    const status = await caseState(w.t.ctx, { caseId });
    expect(await pendingApprovals(w.chief.user!.ctx, {})).toEqual([expect.objectContaining({ caseId, stageKey: 'second_level' })]);
    await expectAuditEvent(w.t, { action: 'performance.conclusion.returned' }, () => decideCase(w.chief.user!.ctx, { caseId, outcome: 'returned', comment: 'Please add the plant migration' }, { expectedVersion: status!.version }));
    expect((await review(w.manager.user!.ctx, { reviewId: anaReviewId })).conclusionState).toBe('returned');
    const second = await concluded(w, anaReviewId);
    expect(second.revision).toBe(2);
    const cases = await w.t.db.select().from(performanceConclusion).where(and(eq(performanceConclusion.reviewId, anaReviewId), eq(performanceConclusion.revision, 2)));
    const nextCase = cases[0]!.approvalCaseId!;
    const nextStatus = await caseState(w.chief.user!.ctx, { caseId: nextCase });
    await expectAuditEvent(w.t, { action: 'performance.conclusion.approved' }, () => decideCase(w.chief.user!.ctx, { caseId: nextCase, outcome: 'approved' }, { expectedVersion: nextStatus!.version }));
    expect((await review(w.manager.user!.ctx, { reviewId: anaReviewId })).state).toBe('ready');
  });
});

describe('release and acknowledgement', () => {
  it('releases with the Result Document, records the assessments once, and lets the reviewee acknowledge', async () => {
    const w = await world();
    const { anaReviewId, brunoReviewId } = await running(w);
    await bothAnswered(w, anaReviewId, 4);
    await concluded(w, anaReviewId);
    const ready = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(ready.parts).toContain('release');
    expect(await myWork(w.manager.user!.ctx, {})).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'release', reviewId: anaReviewId })]));

    await expect(releaseReview(w.ana.user!.ctx, { reviewId: anaReviewId }, { expectedVersion: ready.version })).rejects.toMatchObject({ code: 'no_access' });
    const released = await expectAuditEvent(w.t, { action: 'performance.review.released' }, () => releaseReview(w.manager.user!.ctx, { reviewId: anaReviewId, conversationHeldOn: TODAY }, { expectedVersion: ready.version }));
    expect(released).toMatchObject({ number: 1, acknowledgement: 'pending' });
    await expectImmutable(w.t, performanceResultVersion);
    expect((await auditEventsOf(w.t)).some(event => event.action === 'documents.document.stored')).toBe(true);
    const [version] = await w.t.db.select().from(performanceResultVersion).where(eq(performanceResultVersion.reviewId, anaReviewId));
    expect(version).toMatchObject({ computedValue: '75.00', suggestedCode: 'meets', decidedCode: 'meets', finalCode: 'meets', ratingOutcome: 'rated' });
    expect(recompute(version!.explanation)).toBe('75.00');

    const levels = await standingHistory(w.t.ctx, { relationshipId: w.ana.relationshipId, competencyId: (await review(w.t.ctx, { reviewId: anaReviewId })).managerAnswers!.form.sections[1]!.items[0]!.competency!.competencyId as Id });
    expect(levels).toHaveLength(1);
    expect(levels[0]).toMatchObject({ level: 4, source: { kind: 'review_result', id: anaReviewId, version: 1 } });

    const mine = await review(w.ana.user!.ctx, { reviewId: anaReviewId });
    expect(mine.parts.sort()).toEqual(['acknowledgement', 'result_document', 'stage']);
    expect(mine.result?.content).toMatchObject({ finalRating: { code: 'meets' }, conclusion: { summary: 'A steady year with clear results.' }, reviewee: 'Ana Avaliada' });
    expect(JSON.stringify(mine)).not.toContain('75.00');
    expect(mine.acknowledgement).toMatchObject({ state: 'pending', conversationHeldOn: TODAY, acceptance: { contentHash: expect.any(String) } });

    await expect(acknowledgeResult(w.ana.user!.ctx, { reviewId: anaReviewId, contentHash: 'wrong', confirmed: true })).rejects.toBeTruthy();
    await expectAuditEvent(w.t, { action: 'performance.result.acknowledged' }, () => acknowledgeResult(w.ana.user!.ctx, {
      reviewId: anaReviewId,
      contentHash: mine.acknowledgement!.acceptance!.contentHash,
      confirmed: true,
      reply: 'Thank you; I would like more time on the training plan.',
    }));
    expect((await review(w.manager.user!.ctx, { reviewId: anaReviewId })).acknowledgement).toMatchObject({ state: 'acknowledged', reply: 'Thank you; I would like more time on the training plan.' });
    await expect(declineAcknowledgement(w.ana.user!.ctx, { reviewId: anaReviewId })).rejects.toMatchObject({ details: { rule: 'acknowledgement_closed' } });

    expect(await myReviews(w.ana.user!.ctx, {})).toMatchObject([{ id: anaReviewId, state: 'released', finalRating: { code: 'meets' }, acknowledgement: 'acknowledged' }]);
    const entries = await history(w.manager.user!.ctx, { personId: w.ana.personId });
    expect(entries).toMatchObject([{ reviewId: anaReviewId, finalRating: { code: 'meets' }, template: { number: 1 } }]);

    // Bruno has no user account: self not available, acknowledgement unavailable.
    const brunoManagerRater = await formOf(w.manager, brunoReviewId);
    await submitForm(w.manager.user!.ctx, { raterId: brunoManagerRater, answers: answersFor((await form(w.manager.user!.ctx, { raterId: brunoManagerRater })).form, 3) });
    const brunoConcluding = await review(w.manager.user!.ctx, { reviewId: brunoReviewId });
    expect(brunoConcluding.selfAnswers).toBeNull();
    await submitConclusion(w.manager.user!.ctx, { reviewId: brunoReviewId, summary: 'Reliable on every shift.', decidedRating: 'meets' }, { expectedVersion: brunoConcluding.version });
    const brunoReady = await review(w.manager.user!.ctx, { reviewId: brunoReviewId });
    const brunoReleased = await releaseReview(w.manager.user!.ctx, { reviewId: brunoReviewId }, { expectedVersion: brunoReady.version });
    expect(brunoReleased.acknowledgement).toBe('unavailable');
  });

  it('lets the reviewee decline to acknowledge, and reads a pending one as elapsed after 15 days', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    await bothAnswered(w, anaReviewId);
    await concluded(w, anaReviewId);
    const ready = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    await releaseReview(w.hr.user!.ctx, { reviewId: anaReviewId }, { expectedVersion: ready.version });
    w.clock.set(Instant.parse(`${days(16)}T12:00:00.000Z`));
    expect((await review(w.ana.user!.ctx, { reviewId: anaReviewId })).acknowledgement?.state).toBe('elapsed');
    w.clock.set(Instant.parse(`${days(2)}T12:00:00.000Z`));
    await expectAuditEvent(w.t, { action: 'performance.result.acknowledgement_declined' }, () => declineAcknowledgement(w.ana.user!.ctx, { reviewId: anaReviewId, reply: 'I disagree with the second section.' }));
    expect((await review(w.hr.user!.ctx, { reviewId: anaReviewId })).acknowledgement).toMatchObject({ state: 'declined', reply: 'I disagree with the second section.' });
  });

  it('refuses a release by the Reviewing Manager outside the window', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    await bothAnswered(w, anaReviewId);
    await concluded(w, anaReviewId);
    w.clock.set(Instant.parse(`${days(41)}T12:00:00.000Z`));
    const ready = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    await expect(releaseReview(w.manager.user!.ctx, { reviewId: anaReviewId }, { expectedVersion: ready.version })).rejects.toMatchObject({ details: { rule: 'release_window_closed' } });
  });

  it('records a Result Use as a no-op', async () => {
    const w = await world();
    const { anaReviewId } = await running(w);
    await bothAnswered(w, anaReviewId);
    await concluded(w, anaReviewId);
    const ready = await review(w.manager.user!.ctx, { reviewId: anaReviewId });
    expect(await releaseReview(w.manager.user!.ctx, { reviewId: anaReviewId }, { expectedVersion: ready.version })).toMatchObject({ number: 1 });
  });
});

describe('who reaches a review', () => {
  it('gives a participant only their own reviews, and the Reviewing Manager the ones they conduct', async () => {
    const w = await world();
    const { anaReviewId, brunoReviewId } = await running(w);
    const colleague = await w.member('Carla Colega', { managerId: w.manager.relationshipId });
    await expect(review(colleague.user!.ctx, { reviewId: anaReviewId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(review(w.ana.user!.ctx, { reviewId: brunoReviewId })).rejects.toMatchObject({ code: 'not_found' });
    const managerRater = await formOf(w.manager, anaReviewId);
    await expect(form(w.ana.user!.ctx, { raterId: managerRater })).rejects.toMatchObject({ code: 'not_found' });
    expect(await myWork(colleague.user!.ctx, {})).toEqual([]);
    expect((await teamReviews(w.manager.user!.ctx, {})).map(entry => entry.id).sort()).toEqual([anaReviewId, brunoReviewId].sort());
    expect(await teamReviews(w.ana.user!.ctx, {})).toEqual([]);
    // The chief is higher up the line: the stage only.
    const upper = await review(w.chief.user!.ctx, { reviewId: anaReviewId });
    expect(upper).toMatchObject({ role: 'upper_manager', parts: ['stage'], selfAnswers: null, managerAnswers: null, raters: null });
  });
});
