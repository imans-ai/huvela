/**
 * Rater group results (ADR 0171, ADR 0101) through the engine's entry point: after close, the one
 * cut the fixed rule selects with exact sums and counts; comments under random handles that follow
 * no admission order and name nobody; and the redaction of one comment by its handle, audited
 * without its author.
 */
import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import {
  type AnswerValue, type CollectionView, type IdentityMode, admitRespondent, aggregateCollection, closeCollection, openCollection, publishQuestionnaire,
  raterGroupResults, redactText, submitAnswers,
} from '../../../server/kernel/questionnaire';
import { type TestContext, auditEventsOf, createTestContext, expectAuditEvent } from '../../support';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const form = {
  key: 'performance.raters',
  title: text('Feedback'),
  items: [
    { id: 'teamwork', type: 'scale', text: text('Works well with others'), scale: { min: 1, max: 5 }, allowNotApplicable: true },
    { id: 'recommend', type: 'nps', text: text('Would you work with them again?') },
    { id: 'comment', type: 'text', text: text('Anything else?'), required: false },
  ],
};

const RELATIONS = ['peer', 'report', 'other'];

const person = (key: string) => deterministicId('questionnaire-rater-groups-test', key);

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

interface Rater {
  readonly key: string;
  readonly relation: string;
  readonly answers: Record<string, AnswerValue>;
}

async function openRaters(t: TestContext, options: { identityMode?: IdentityMode; minGroupSize?: number } = {}): Promise<CollectionView> {
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: form });
  const identityMode = options.identityMode ?? 'anonymous';
  return openCollection(t.ctx, {
    versionId,
    identityMode,
    dataClass: 'performance',
    dimensions: ['relation'],
    ...(identityMode === 'anonymous' ? { protocol: 'rater_group' as const } : {}),
    ...(options.minGroupSize ? { minGroupSize: options.minGroupSize } : {}),
  });
}

/** Admits each rater with their own Host User under their Relation, and has each answer. */
async function answeredBy(t: TestContext, target: CollectionView, raters: readonly Rater[]): Promise<void> {
  for (const rater of raters) {
    const userId = `user-${rater.key}`;
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person(rater.key), userId }, group: { relation: rater.relation } });
    const respondent = await t.asUser({ id: userId, name: rater.key }, { permissions: ['huvela.self.use'] });
    await submitAnswers(respondent.ctx, { admissionId: admission.id, answers: rater.answers });
  }
}

const raters = (relation: string, points: readonly number[], comments: readonly string[] = []): Rater[] => points.map((point, i) => ({
  key: `${relation}${i}`,
  relation,
  answers: { teamwork: point, recommend: 10 - point, ...(comments[i] ? { comment: comments[i] } : {}) },
}));

async function closedWith(t: TestContext, answers: readonly Rater[]): Promise<CollectionView> {
  const target = await openRaters(t);
  await answeredBy(t, target, answers);
  return closeCollection(t.ctx, { collectionId: target.id });
}

describe('the one cut', () => {
  it('gives each Relation alone when every Relation with answers has the minimum, with sums equal to the answers given', async () => {
    const t = await createTestContext();
    const target = await closedWith(t, [...raters('peer', [1, 4, 5]), ...raters('report', [2, 2, 3, 5]), { key: 'na', relation: 'report', answers: { teamwork: 'not_applicable', recommend: 6 } }]);
    const results = await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS });
    expect(results).toMatchObject({ collectionId: target.id, minGroupSize: 3, cut: 'relations' });
    expect(results.groups.map(group => [group.relations, group.responses])).toEqual([[['peer'], 3], [['report'], 5]]);
    const [peer, report] = results.groups;
    expect(peer!.items).toMatchObject([{ item: 'teamwork', count: 3, sum: 10, notApplicable: 0 }, { item: 'recommend', count: 3, sum: 20 }]);
    expect(report!.items).toMatchObject([{ item: 'teamwork', count: 4, sum: 12, notApplicable: 1 }, { item: 'recommend', count: 5, sum: 34 }]);
  });

  it('gives only the pooled group when one Relation is below the minimum, never a Relation beside it', async () => {
    const t = await createTestContext();
    const target = await closedWith(t, [...raters('peer', [1, 4, 5]), ...raters('report', [2, 5])]);
    const results = await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS });
    expect(results.cut).toBe('pooled');
    expect(results.groups).toHaveLength(1);
    expect(results.groups[0]).toMatchObject({ relations: ['peer', 'report'], responses: 5, items: [{ item: 'teamwork', count: 5, sum: 17 }, { item: 'recommend', count: 5, sum: 33 }] });
  });

  it('gives nothing, comments included, when the pool is below the minimum', async () => {
    const t = await createTestContext();
    const target = await closedWith(t, [...raters('peer', [1], ['Hard to reach']), ...raters('report', [5])]);
    expect(await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS }))
      .toEqual({ collectionId: target.id, minGroupSize: 3, cut: 'none', groups: [], texts: [] });
  });

  it('keeps a minimum the opening area raised', async () => {
    const t = await createTestContext();
    const target = await openRaters(t, { minGroupSize: 4 });
    await answeredBy(t, target, [...raters('peer', [1, 2, 3]), ...raters('report', [4])]);
    await closeCollection(t.ctx, { collectionId: target.id });
    expect(await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS })).toMatchObject({ minGroupSize: 4, cut: 'pooled', groups: [{ responses: 4 }] });
  });
});

describe('refusals', () => {
  it('answers nothing before close, or when a Relation that answered is left out', async () => {
    const t = await createTestContext();
    const target = await openRaters(t);
    await answeredBy(t, target, [...raters('peer', [1, 2, 3]), ...raters('report', [4, 5])]);
    expect(await rejection(raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.results_after_close' });
    await closeCollection(t.ctx, { collectionId: target.id });
    expect(await rejection(raterGroupResults(t.ctx, { collectionId: target.id, relations: ['peer'] })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.rater_relations_incomplete' });
    expect(await rejection(raterGroupResults(t.ctx, { collectionId: target.id, relations: [] }))).toMatchObject({ code: 'invalid_input' });
  });

  it('is refused for a survey and for identified and confidential collections', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: form });
    const survey = await openCollection(t.ctx, {
      versionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment', dimensions: ['unit'], release: { views: [{ key: 'by_unit', groupBy: ['unit'] }] },
    });
    const identified = await openRaters(t, { identityMode: 'identified' });
    const confidential = await openRaters(t, { identityMode: 'confidential' });
    for (const target of [survey, identified, confidential]) {
      await closeCollection(t.ctx, { collectionId: target.id });
      expect(await rejection(raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS })))
        .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.rater_group_only' });
      expect(await rejection(redactText(t.ctx, { collectionId: target.id, handle: person('any'), reason: 'Abusive' })))
        .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.rater_group_only' });
    }
  });
});

describe('comments', () => {
  const comments = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];

  it('come back under random handles, with no person key and not in admission order', async () => {
    const runs: { handles: Id[]; texts: string[] }[] = [];
    for (let run = 0; run < 2; run += 1) {
      const t = await createTestContext();
      const target = await closedWith(t, raters('peer', [1, 2, 3, 4, 5, 1, 2, 3], comments));
      const results = await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS });
      for (const entry of results.texts) expect(Object.keys(entry).sort()).toEqual(['handle', 'item', 'text']);
      for (let i = 0; i < 8; i += 1) expect(JSON.stringify(results)).not.toContain(person(`peer${i}`));
      expect([...results.texts.map(entry => entry.text)].sort()).toEqual(comments);
      runs.push({ handles: results.texts.map(entry => entry.handle), texts: results.texts.map(entry => entry.text) });
    }
    const [first, second] = runs;
    expect(new Set([...first!.handles, ...second!.handles]).size).toBe(16);
    expect(first!.texts).not.toEqual(comments);
    expect(second!.texts).not.toEqual(comments);
    expect(first!.handles).toEqual([...first!.handles].sort());
  });

  it('a redaction removes one comment from every read and records an audit event about the collection, without its author or text', async () => {
    const t = await createTestContext();
    const target = await closedWith(t, raters('peer', [1, 2, 3], ['Helpful', 'An insult', 'Clear goals']));
    const before = await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS });
    const insult = before.texts.find(entry => entry.text === 'An insult')!;
    const hr = await t.asUser({ id: 'user-hr', name: 'HR' }, { permissions: ['huvela.self.use'] });
    const events = (await auditEventsOf(t)).length;
    expect(await expectAuditEvent(t, {
      action: 'questionnaire.text.redacted',
      subject: { kind: 'questionnaire_collection', id: target.id, personId: null },
      actor: { id: 'user-hr' },
      reason: 'Insulting wording',
    }, () => redactText(hr.ctx, { collectionId: target.id, handle: insult.handle, reason: 'Insulting wording' }))).toEqual({ collectionId: target.id, item: 'comment' });
    const recorded = (await auditEventsOf(t)).slice(events);
    expect(recorded).toHaveLength(1);
    expect(JSON.stringify(recorded)).not.toContain('insult');
    for (let i = 0; i < 3; i += 1) expect(JSON.stringify(recorded)).not.toContain(person(`peer${i}`));

    const after = await raterGroupResults(t.ctx, { collectionId: target.id, relations: RELATIONS });
    expect(after.texts.map(entry => entry.text).sort()).toEqual(['Clear goals', 'Helpful']);
    expect(after.groups).toEqual(before.groups);
    expect(JSON.stringify(await aggregateCollection(t.ctx, { collectionId: target.id }))).not.toContain('An insult');
    expect(await rejection(redactText(t.ctx, { collectionId: target.id, handle: insult.handle, reason: 'Again' }))).toMatchObject({ code: 'not_found' });
  });

  it('a redaction names a comment of this collection only, after close, with a reason', async () => {
    const t = await createTestContext();
    const target = await closedWith(t, raters('peer', [1, 2, 3], ['One', 'Two', 'Three']));
    const other = await closedWith(t, raters('peer', [1, 2, 3], ['Four', 'Five', 'Six']));
    const [handle] = (await raterGroupResults(t.ctx, { collectionId: other.id, relations: RELATIONS })).texts.map(entry => entry.handle);
    expect(await rejection(redactText(t.ctx, { collectionId: target.id, handle: handle!, reason: 'Abusive' }))).toMatchObject({ code: 'not_found' });
    expect(await rejection(redactText(t.ctx, { collectionId: target.id, handle: handle!, reason: ' ' }))).toMatchObject({ code: 'invalid_input' });
    expect(await rejection(redactText(t.ctx, { collectionId: target.id, handle: 'not-a-handle' as Id, reason: 'Abusive' }))).toMatchObject({ code: 'invalid_input' });
    const open = await openRaters(t);
    expect(await rejection(redactText(t.ctx, { collectionId: open.id, handle: handle!, reason: 'Abusive' })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.results_after_close' });
    expect((await raterGroupResults(t.ctx, { collectionId: other.id, relations: RELATIONS })).texts).toHaveLength(3);
  });
});
