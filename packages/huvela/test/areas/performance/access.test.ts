/**
 * Access cases of the `performance` spine's reads about a Person, declared as data and run by the
 * shared matrix: HR reaches a review, a cycle's reviews and a Person's history only through a Grant
 * over the reviewee's Legal Entity; a form and one's own reviews only reach the Person they belong
 * to, never a Grant.
 */
import {
  cycleReviews, form, launchCycle, myWork, previewPopulation, publishRatingScale, publishTemplate, releaseReview, review, saveCycleDraft, saveTemplateDraft, submitConclusion,
  submitForm,
} from '../../../server/areas/performance';
import { defaults as performanceDefaults } from '../../../server/areas/performance/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import cycleReviewsRoute from '../../../server/api/huvela/ui/performance/cycles/[cycleId]/reviews.get';
import formRoute from '../../../server/api/huvela/ui/performance/forms/[raterId].get';
import historyRoute from '../../../server/api/huvela/ui/performance/history/[personId].get';
import myReviewsRoute from '../../../server/api/huvela/ui/performance/my-reviews.get';
import reviewRoute from '../../../server/api/huvela/ui/performance/reviews/[reviewId].get';
import { TEST_NOW, type TestContext, describeAccessCases, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('performance', performanceDefaults);

const TODAY = LocalDate.parse(TEST_NOW.slice(0, 10));
const SINCE = LocalDate.parse('2024-01-02');
const days = (count: number) => LocalDate.addDays(TODAY, count);
const en = (text: string) => ({ 'en': text, 'pt-br': text });

/** A manager-only template, so a review can be concluded without its reviewee's account. */
async function managerTemplate(t: TestContext, relations: readonly ('self' | 'manager')[] = ['manager']): Promise<Id> {
  const scale = await publishRatingScale(t.ctx, {
    family: 'matrix',
    name: en('Matrix'),
    labels: [{ code: 'meets', name: en('Meets'), from: '0' }, { code: 'exceeds', name: en('Exceeds'), from: '80' }],
  });
  const draft = await saveTemplateDraft(t.ctx, {
    code: 'matrix',
    name: en('Matrix review'),
    definition: {
      relations: [...relations],
      releaseMode: 'manager_within_window',
      conclusionApproval: false,
      ratingScaleId: scale.id,
      sections: [
        {
          id: 'results',
          instrument: 'questions',
          title: en('Results'),
          weight: 1,
          computable: true,
          answeredBy: Object.fromEntries(relations.map(relation => [relation, relation === 'manager' ? 1 : 0])),
          scale: { points: [en('Low'), en('Mid'), en('High')].map(label => ({ label })) },
          items: [{ id: 'delivery', kind: 'rating', text: en('Delivers') }],
        },
        { id: 'overall', instrument: 'overall', title: en('Overall') },
      ],
    },
  });
  return (await publishTemplate(t.ctx, { templateId: draft.id }, { expectedVersion: draft.version })).current!.id;
}

/** A running cycle over the given relationships; returns its id. */
async function launched(t: TestContext, versionId: Id, relationshipIds: readonly Id[]): Promise<Id> {
  const rule = { predicates: [{ kind: 'job', values: [newId()] }], include: [...relationshipIds] };
  const draft = await saveCycleDraft(t.ctx, {
    name: 'Matrix cycle',
    templateVersionId: versionId,
    period: { from: days(-365), to: days(-1) },
    referenceDate: TODAY,
    schedule: { answeringDue: days(10), conclusionDue: days(20), releaseFrom: TODAY, releaseUntil: days(40) },
    rule,
  });
  const preview = await previewPopulation(t.ctx, { rule, referenceDate: TODAY });
  return (await launchCycle(t.ctx, { cycleId: draft.id, previewHash: preview.hash }, { expectedVersion: draft.version })).id;
}

/** A review of the subject Person in a running cycle (no Reviewing Manager); returns the cycle and the review. */
async function runningReview(t: TestContext, subject: { relationshipId: Id }, relations: readonly ('self' | 'manager')[] = ['manager']) {
  const cycleId = await launched(t, await managerTemplate(t, relations), [subject.relationshipId]);
  const [entry] = await cycleReviews(t.ctx, { cycleId });
  return { cycleId, reviewId: entry!.id };
}

/**
 * A released review of the subject Person, on a second relationship of theirs in the same Legal
 * Entity whose manager has a user account and conducts it.
 */
async function releasedReview(t: TestContext, subject: { personId: Id; legalEntityId: Id }): Promise<Id> {
  await ensureDefaults(t.ctx);
  const manager = t.people.addRelationship({ name: 'Matrix Manager', legalEntityId: subject.legalEntityId, start: SINCE });
  const reviewed = t.people.addRelationship({ personId: subject.personId, legalEntityId: subject.legalEntityId, start: SINCE, managerId: manager.relationshipId });
  const user = await t.asUser({ id: `matrix-manager-${newId()}` }, { permissions: ['huvela.performance.participate'] as never });
  await linkFor(t, user, manager.personId);
  const { reviewId } = await runningReview(t, reviewed);
  const work = await myWork(user.ctx, {});
  const raterId = work.find(entry => entry.kind === 'form' && entry.reviewId === reviewId)!.raterId!;
  const opened = await form(user.ctx, { raterId });
  await submitForm(user.ctx, { raterId, answers: { [opened.form.sections[0]!.items[0]!.id]: 3 } });
  const concluding = await review(user.ctx, { reviewId });
  await submitConclusion(user.ctx, { reviewId, summary: 'A fictional summary.', decidedRating: concluding.computed?.suggested?.code ?? 'exceeds' }, { expectedVersion: concluding.version });
  const ready = await review(user.ctx, { reviewId });
  await releaseReview(user.ctx, { reviewId }, { expectedVersion: ready.version });
  return reviewId;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/reviews/[reviewId]',
  route: reviewRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    return { params: { reviewId: (await runningReview(t, subject)).reviewId } };
  },
  population: {
    capability: 'huvela.performance.view',
    arrange: async (t, subject) => {
      const { reviewId } = await runningReview(t, subject);
      return { request: { params: { reviewId } }, markers: [reviewId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/cycles/[cycleId]/reviews',
  route: cycleReviewsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    return { params: { cycleId: (await runningReview(t, subject)).cycleId } };
  },
  population: {
    capability: 'huvela.performance.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const { cycleId, reviewId } = await runningReview(t, subject);
      return { request: { params: { cycleId } }, markers: [reviewId, subject.relationshipId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/history/[personId]',
  route: historyRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    await releasedReview(t, { personId: subject.personId, legalEntityId: legalEntityId! });
    return { params: { personId: subject.personId } };
  },
  anotherOrganization: (response) => {
    if (response.status !== 200) throw new Error(`history answered ${response.status}`);
    if (JSON.stringify(response.body) !== '[]') throw new Error('history revealed another Organization\'s review');
  },
  population: {
    capability: 'huvela.performance.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const reviewId = await releasedReview(t, subject);
      return { request: { params: { personId: subject.personId } }, markers: [reviewId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/forms/[raterId]',
  route: formRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    await runningReview(t, subject, ['self', 'manager']);
    return { params: { raterId: newId() } };
  },
  selfOnly: {
    capability: 'huvela.performance.view',
    arrange: async (t, subject) => {
      const { reviewId } = await runningReview(t, subject, ['self', 'manager']);
      const view = await review(t.ctx, { reviewId });
      const self = view.raters!.find(entry => entry.relation === 'self')!;
      return { request: { params: { raterId: self.id } }, markers: [self.id, reviewId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/my-reviews',
  route: myReviewsRoute,
  arrange: async () => ({}),
  anotherOrganization: (response) => {
    if (response.status !== 200 || JSON.stringify(response.body) !== '[]') throw new Error('my reviews revealed another Organization\'s review');
  },
  selfOnly: {
    capability: 'huvela.performance.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const { reviewId } = await runningReview(t, subject, ['self', 'manager']);
      return { request: {}, markers: [reviewId] };
    },
  },
});
