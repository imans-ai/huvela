/**
 * Access cases of the reads about a Person that Review Programmes add, declared as data and run by
 * the shared matrix: the reviews a programme enrolled, with their anchor dates, are listed in its
 * anchor month's cycle only to HR whose Grant covers the reviewee's Legal Entity. Programmes
 * themselves are Organization settings about no Person (the Host Permission is the check, as the
 * matrix's Host cases show).
 */
import { cycleReviews, cycles, programme, publishTemplate, saveProgramme, saveTemplateDraft, setProgrammeState } from '../../../server/areas/performance';
import { defaults as performanceDefaults } from '../../../server/areas/performance/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import cycleReviewsRoute from '../../../server/api/huvela/ui/performance/cycles/[cycleId]/reviews.get';
import programmeRoute from '../../../server/api/huvela/ui/performance/programmes/[programmeId].get';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('performance', performanceDefaults);

const en = (text: string) => ({ 'en': text, 'pt-br': text });

/** A manager-only template, published; returns its id. */
async function template(t: TestContext): Promise<Id> {
  const draft = await saveTemplateDraft(t.ctx, {
    code: `programme-${newId().slice(-8)}`,
    name: en('Programme review'),
    definition: {
      relations: ['manager'],
      releaseMode: 'manager_within_window',
      conclusionApproval: false,
      ratingScaleId: null,
      sections: [{
        id: 'notes',
        instrument: 'questions',
        title: en('Notes'),
        weight: 1,
        computable: false,
        answeredBy: { manager: 1 },
        scale: { points: [en('Low'), en('High')].map(label => ({ label })) },
        items: [{ id: 'routine', kind: 'rating', text: en('Knows the routine') }],
      }],
    },
  });
  return (await publishTemplate(t.ctx, { templateId: draft.id }, { expectedVersion: draft.version })).id;
}

/** An active anniversary programme that enrols only the subject; returns its cycle and the review. */
async function enrolled(t: TestContext, subject: { relationshipId: Id }): Promise<{ cycleId: Id; reviewId: Id; programmeId: Id }> {
  const created = await saveProgramme(t.ctx, {
    name: `Matrix programme ${newId().slice(-6)}`,
    templateId: await template(t),
    anchor: { kind: 'anniversary' },
    offsets: { opens: -20, answeringDue: -10, answeringCutoff: -5, conclusionDue: 0, releaseFrom: 0, releaseUntil: 14 },
    rule: { predicates: [{ kind: 'job', values: [newId()] }], include: [subject.relationshipId] },
  });
  await setProgrammeState(t.ctx, { programmeId: created.id, state: 'active' }, { expectedVersion: created.version });
  for (const cycle of (await cycles(t.ctx, {})).filter(entry => entry.programme?.id === created.id)) {
    const [review] = await cycleReviews(t.ctx, { cycleId: cycle.id });
    if (review) return { cycleId: cycle.id, reviewId: review.id, programmeId: created.id };
  }
  throw new Error('the programme enrolled nobody');
}

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/cycles/[cycleId]/reviews (a programme\'s cycle)',
  route: cycleReviewsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Programa', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-03-01') });
    return { params: { cycleId: (await enrolled(t, subject)).cycleId } };
  },
  population: {
    capability: 'huvela.performance.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const { cycleId, reviewId } = await enrolled(t, subject);
      return { request: { params: { cycleId } }, markers: [reviewId, subject.relationshipId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/programmes/[programmeId]',
  route: programmeRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Programa', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-03-01') });
    const { programmeId } = await enrolled(t, subject);
    return { params: { programmeId: (await programme(t.ctx, { programmeId })).id } };
  },
});
