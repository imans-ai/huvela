/**
 * The item types and definition options through the
 * engine's entry point and routes: a form with a heading, a date, an exact number, yes/no, a
 * Person, an attachment, a condition, "not applicable" and a required comment is published,
 * answered and read back; a Person answer names a Person the people port knows, found through the
 * admission's people search; an anonymous collection asks for no attachment and no Person;
 * aggregates count "not applicable" apart.
 */
import { describe, expect, it } from 'vitest';
import peopleRoute from '../../../server/api/huvela/ui/questionnaire/admissions/[admissionId]/people.get';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import {
  type AnswerReader, admissionPeople, admissionToAnswer, admitRespondent, aggregateCollection, changeIdentityMode, collectionResponses, openCollection,
  publishQuestionnaire, saveDraftAnswers, submitAnswers,
} from '../../../server/kernel/questionnaire';
import { type TestContext, createTestContext, describeAccessCases, grantFor } from '../../support';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });
const id = (key: string) => deterministicId('questionnaire-item-types-test', key);

const form = {
  key: 'services.leave_request',
  title: text('Leave request'),
  items: [
    { id: 'about_you', type: 'heading', text: text('About your leave') },
    { id: 'first_day', type: 'date', text: text('First day') },
    { id: 'days', type: 'number', text: text('Days'), min: 0.5, max: 30, decimals: 1 },
    { id: 'has_cover', type: 'yes_no', text: text('Has someone agreed to cover?') },
    { id: 'cover', type: 'person', text: text('Who covers?'), showIf: { item: 'has_cover', anyOf: ['yes'] } },
    { id: 'certificate', type: 'attachment', text: text('Certificate'), required: false },
    { id: 'support', type: 'scale', text: text('Support from your team'), scale: { min: 1, max: 5 }, allowNotApplicable: true, commentAtOrBelow: { point: 2, item: 'why' } },
    { id: 'why', type: 'text', text: text('Why?'), required: false },
  ],
};

const CAPABILITY = 'huvela.people.view' as const;

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

const refusedPaths = (error: HuvelaError) => (error.details as { issues: { path: unknown[] }[] }).issues.map(issue => issue.path.join('.'));

/** An identified collection of the form, a Respondent admitted with a Host User, and a colleague the people port knows. */
async function arrange() {
  const t = await createTestContext();
  const respondentId = t.people.addPerson({ name: 'Rafaela Teixeira' });
  const colleague = t.people.addPerson({ name: 'Bruno Carvalho' });
  t.people.addPerson({ name: 'Bianca Moura' });
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: form });
  const target = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'employment' });
  const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: respondentId, userId: 'user-rafaela' } });
  const respondent = await t.asUser({ id: 'user-rafaela', name: 'Rafaela' }, { permissions: ['huvela.self.use'] });
  return { t, target, admission, respondent, respondentId, colleague, versionId };
}

describe('a form with the newer item types', () => {
  it('is shown to the Respondent with its heading, condition and options', async () => {
    const { admission, respondent } = await arrange();
    const shown = await admissionToAnswer(respondent.ctx, { admissionId: admission.id });
    expect(shown.definition.items.map(item => item.type)).toEqual(['heading', 'date', 'number', 'yes_no', 'person', 'attachment', 'scale', 'text']);
    expect(shown.definition.items[4]).toMatchObject({ showIf: { item: 'has_cover', anyOf: ['yes'] } });
    expect(shown.definition.items[6]).toMatchObject({ allowNotApplicable: true, commentAtOrBelow: { point: 2, item: 'why' } });
  });

  it('stores every answer and reads it back as sent', async () => {
    const { t, target, admission, respondent, respondentId, colleague } = await arrange();
    const certificate = id('certificate-document');
    const answers = { first_day: '2026-12-01', days: 2.5, has_cover: 'yes', cover: colleague, certificate, support: 2, why: 'Nobody answered my messages' };
    await submitAnswers(respondent.ctx, { admissionId: admission.id, answers });
    const reader = await t.asUser({ id: 'user-hr', name: 'HR' }, { permissions: [CAPABILITY] });
    await grantFor(t, reader, { capabilities: [CAPABILITY], dataClasses: ['employment'] });
    const read: AnswerReader = { capability: CAPABILITY, subject: { personId: respondentId } };
    const [stored] = await collectionResponses(reader.ctx, { collectionId: target.id, reader: read });
    expect(stored!.answers).toEqual(answers);
  });

  it('drops the answer of a question whose condition is not met, and requires it when it is', async () => {
    const { t, target, admission, respondent, respondentId } = await arrange();
    const base = { first_day: '2026-12-01', days: 1, support: 'not_applicable' };
    const error = await rejection(submitAnswers(respondent.ctx, { admissionId: admission.id, answers: { ...base, has_cover: 'yes' } }));
    expect(error.code).toBe('invalid_input');
    expect(refusedPaths(error)).toEqual(['answers.cover']);

    await submitAnswers(respondent.ctx, { admissionId: admission.id, answers: { ...base, has_cover: 'no', cover: id('someone-chosen-before') } });
    const reader = await t.asUser({ id: 'user-hr', name: 'HR' }, { permissions: [CAPABILITY] });
    await grantFor(t, reader, { capabilities: [CAPABILITY], dataClasses: ['employment'] });
    const [stored] = await collectionResponses(reader.ctx, { collectionId: target.id, reader: { capability: CAPABILITY, subject: { personId: respondentId } } });
    expect(stored!.answers).toEqual({ ...base, has_cover: 'no' });
  });

  it('requires the comment of a scale answered at or below its point', async () => {
    const { admission, respondent } = await arrange();
    const error = await rejection(submitAnswers(respondent.ctx, { admissionId: admission.id, answers: { first_day: '2026-12-01', days: 1, has_cover: 'no', support: 1 } }));
    expect(refusedPaths(error)).toEqual(['answers.why']);
  });

  it('refuses a Person the people port does not know, on submission and in a draft', async () => {
    const { admission, respondent } = await arrange();
    const answers = { first_day: '2026-12-01', days: 1, has_cover: 'yes', cover: id('nobody'), support: 4 };
    expect(refusedPaths(await rejection(submitAnswers(respondent.ctx, { admissionId: admission.id, answers })))).toEqual(['answers.cover']);
    expect(refusedPaths(await rejection(saveDraftAnswers(respondent.ctx, { admissionId: admission.id, answers, expectedVersion: 0 })))).toEqual(['answers.cover']);
  });
});

describe('the people search of a Person question', () => {
  it('finds people by name for the Respondent, from two letters', async () => {
    const { admission, respondent, colleague } = await arrange();
    expect(await admissionPeople(respondent.ctx, { admissionId: admission.id, item: 'cover', text: 'bru' }))
      .toEqual([{ personId: colleague, displayName: 'Bruno Carvalho' }]);
    expect((await admissionPeople(respondent.ctx, { admissionId: admission.id, item: 'cover', text: 'b' }))).toEqual([]);
  });

  it('is "not found" for another person\'s admission and for an item that is not a Person question', async () => {
    const { t, admission, respondent } = await arrange();
    const other = await t.asUser({ id: 'user-other', name: 'Other' }, { permissions: ['huvela.self.use'] });
    expect((await rejection(admissionPeople(other.ctx, { admissionId: admission.id, item: 'cover', text: 'bru' }))).code).toBe('not_found');
    expect((await rejection(admissionPeople(respondent.ctx, { admissionId: admission.id, item: 'why', text: 'bru' }))).code).toBe('not_found');
  });

  it('answers through its route', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    const admission = await admissionOfViewer(t);
    const colleague = t.people.addPerson({ name: 'Bruno Carvalho' });
    expect(await t.request(peopleRoute, { params: { admissionId: admission.id }, query: { item: 'cover', text: 'Bruno' } }))
      .toMatchObject({ status: 200, body: [{ personId: colleague, displayName: 'Bruno Carvalho' }] });
  });
});

/** The viewer of `t` admitted to an identified collection of the form. */
async function admissionOfViewer(t: TestContext) {
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: form });
  const target = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'employment' });
  const userId = t.ctx.actor.kind === 'user' ? t.ctx.actor.userId : '';
  return admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: id(`viewer-${userId}`), userId } });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/questionnaire/admissions/[admissionId]/people',
  route: peopleRoute,
  arrange: async t => ({ params: { admissionId: (await admissionOfViewer(t)).id }, query: { item: 'cover', text: 'Bruno' } }),
});

describe('an anonymous collection', () => {
  it('asks for no attachment and no Person, when it opens or becomes anonymous', async () => {
    const { t, versionId } = await arrange();
    const opening = await rejection(openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'employment' }));
    expect(opening).toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.identifying_items_anonymous' });
    const confidential = await openCollection(t.ctx, { versionId, identityMode: 'confidential', dataClass: 'employment' });
    const change = await rejection(changeIdentityMode(t.ctx, { collectionId: confidential.id, identityMode: 'anonymous', protocol: 'rater_group' }, { expectedVersion: 1 }));
    expect(change.i18nKey).toBe('huvela.questionnaire.errors.identifying_items_anonymous');
  });
});

describe('aggregates', () => {
  it('count "not applicable" apart and leave it out of the mean', async () => {
    const { t, target } = await arrange();
    const scores: (number | string)[] = [5, 3, 'not_applicable', 4];
    for (const [index, support] of scores.entries()) {
      const personId: Id = t.people.addPerson({ name: `Respondent ${index}` });
      const userId = `user-respondent-${index}`;
      const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId, userId } });
      const respondent = await t.asUser({ id: userId, name: userId }, { permissions: ['huvela.self.use'] });
      await submitAnswers(respondent.ctx, { admissionId: admission.id, answers: { first_day: '2026-12-01', days: 1, has_cover: index % 2 === 0 ? 'yes' : 'no', cover: index % 2 === 0 ? personId : null, support } });
    }
    const result = await aggregateCollection(t.ctx, { collectionId: target.id });
    expect(result.total.suppressed).toBe(false);
    const items = result.total.suppressed ? [] : result.total.items;
    expect(items.map(item => item.item)).toEqual(['first_day', 'days', 'has_cover', 'cover', 'certificate', 'support']);
    expect(items.find(item => item.item === 'support')).toMatchObject({ answered: 3, notApplicable: 1, mean: 4 });
    expect(items.find(item => item.item === 'has_cover')).toMatchObject({ answered: 4, distribution: [{ value: 'yes', count: 2 }, { value: 'no', count: 2 }] });
    expect(items.find(item => item.item === 'cover')).toMatchObject({ answered: 2, distribution: [] });
  });
});
