/**
 * Access cases of Feedback's routes, declared as data and run by the shared matrix: no profile or
 * Grant reads anyone's Feedback (only the Person it was sent to, and their manager as the
 * visibility allows, which `feedback.test.ts` covers case by case); a moderator reaches a reported
 * item only through a Grant covering its recipient's Legal Entity (or its author's); the requests
 * are their asker's and invitee's alone.
 */
import { reportFeedback, requestFeedback, sendFeedback } from '../../../server/areas/performance';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { newId } from '../../../server/kernel/ids';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import feedbackForRoute from '../../../server/api/huvela/ui/performance/feedback/people/[personId].get';
import moderationRoute from '../../../server/api/huvela/ui/performance/feedback/moderation.get';
import requestsRoute from '../../../server/api/huvela/ui/performance/feedback/requests.get';
import { type TestContext, describeAccessCases, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);

const SINCE = LocalDate.parse('2024-01-02');

/** A colleague of the subject, linked to a user who holds only `huvela.performance.participate`. */
async function colleague(t: TestContext, legalEntityId: string) {
  const relationship = t.people.addRelationship({ name: 'Matrix Colleague', legalEntityId: legalEntityId as never, start: SINCE });
  const user = await t.asUser({ id: `feedback-author-${newId()}` }, { permissions: ['huvela.performance.participate'] as never });
  await linkFor(t, user, relationship.personId);
  return { ...relationship, user };
}

/** The subject linked to a user of their own, so that they report what they received. */
async function linked(t: TestContext, personId: string) {
  const user = await t.asUser({ id: `feedback-subject-${newId()}` }, { permissions: ['huvela.performance.participate'] as never });
  await linkFor(t, user, personId as never);
  return user;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/feedback/people/[personId]',
  route: feedbackForRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    const author = await colleague(t, legalEntityId!);
    await sendFeedback(author.user.ctx, { recipientPersonId: subject.personId, framework: 'none', body: { text: 'Obrigada pela ajuda.' } });
    return { params: { personId: subject.personId } };
  },
  anotherOrganization: (response) => {
    if (response.status !== 200) throw new Error(`feedback answered ${response.status}`);
    if ((response.body as { received: unknown[] }).received.length !== 0) throw new Error('feedback revealed another Organization\'s item');
  },
  selfOnly: {
    capability: 'huvela.performance.participate',
    expect: 'absent',
    arrange: async (t, subject) => {
      const author = await colleague(t, subject.legalEntityId);
      const sent = await sendFeedback(author.user.ctx, {
        recipientPersonId: subject.personId,
        framework: 'none',
        visibility: 'recipient_and_manager',
        body: { text: 'Obrigada pela ajuda.' },
      });
      return { request: { params: { personId: subject.personId } }, markers: [sent.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/feedback/moderation',
  route: moderationRoute,
  arrange: async () => ({}),
  anotherOrganization: (response) => {
    if (response.status !== 200 || (response.body as { items: unknown[] }).items.length !== 0) throw new Error('the queue revealed another Organization\'s item');
  },
  population: {
    capability: 'huvela.performance.moderate',
    expect: 'absent',
    arrange: async (t, subject) => {
      const author = await colleague(t, subject.legalEntityId);
      const sent = await sendFeedback(author.user.ctx, { recipientPersonId: subject.personId, framework: 'none', body: { text: 'Um comentário reportado.' } });
      await reportFeedback((await linked(t, subject.personId)).ctx, { feedbackId: sent.id, reason: 'other' });
      return { request: {}, markers: [sent.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/feedback/requests',
  route: requestsRoute,
  arrange: async () => ({}),
  anotherOrganization: (response) => {
    const body = response.body as { asked: unknown[]; invited: unknown[] };
    if (response.status !== 200 || body.asked.length + body.invited.length !== 0) throw new Error('requests revealed another Organization\'s');
  },
  selfOnly: {
    capability: 'huvela.performance.participate',
    expect: 'absent',
    // A colleague asks the subject for feedback: the invitation is the subject's alone.
    arrange: async (t, subject) => {
      const asker = await colleague(t, subject.legalEntityId);
      const asked = await requestFeedback(asker.user.ctx, { inviteePersonIds: [subject.personId], prompt: 'Como foi a minha apresentação?' });
      return { request: {}, markers: [asked.id] };
    },
  },
});
