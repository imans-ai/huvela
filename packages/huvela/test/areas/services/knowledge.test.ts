import { afterAll, beforeAll, expect, it } from 'vitest';
import { privacy } from '../../../server/areas/services/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { article, articleFeedback, markAnswered, publishArticle, publishedArticles, retireArticle, reviewItems, saveArticleDraft, saveDesk, setArticleSettings, submitArticleForReview } from '../../../server/areas/services';
import { createPolicy, publishPolicyVersion } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { search } from '../../../server/kernel/nav';
import { drainOutbox } from '../../../server/kernel/outbox';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const now = Instant.parse('2026-11-16T13:00:00Z');
const day = LocalDate.parse;
let unregister: () => void;
beforeAll(() => {
  const removeDefaults = registerDefaults('documents', documentDefaults);
  const removePrivacy = registerProcessingDeclarations(privacy.map(declaration => ({ module: 'services', declaration })));
  unregister = () => {
    removeDefaults();
    removePrivacy();
  };
});
afterAll(() => unregister());

async function world() {
  const clock = manualClock(now);
  const t = await createTestContext({ clock });
  const [entity] = await testLegalEntities(t, 1);
  const add = (name: string, start = day('2022-01-01')) => t.people.addRelationship({ name, legalEntityId: entity!, start });
  const writer = await t.asUser({ id: 'writer' }, { permissions: ['huvela.services.configure', 'huvela.knowledge.write', 'huvela.policies.publish'] });
  const editor = await t.asUser({ id: 'editor' }, { permissions: ['huvela.services.handle', 'huvela.self.use'] });
  const reader = await t.asUser({ id: 'reader' }, { permissions: ['huvela.self.use'] });
  const preHire = await t.asUser({ id: 'new' }, { permissions: ['huvela.self.use'] });
  const person = add('Reader');
  await linkFor(t, editor, add('Editor').personId);
  await linkFor(t, reader, person.personId);
  const future = add('New', day('2026-12-01'));
  await linkFor(t, preHire, future.personId);
  const { profile } = await grantFor(t, editor, { capabilities: ['huvela.services.handle'], dataClasses: ['employment'], legalEntityIds: [entity!] });
  await saveDesk(writer.ctx, { key: 'hr', name: 'HR', profiles: [profile.key] });
  return { t, writer, editor, reader, preHire, person, future, clock, entity: entity! };
}

const draft = { key: 'finding-help', desk: 'hr', locale: 'pt-br', title: 'Orientação', summary: 'Onde começar', body: '## Primeiros passos\n\nProcure a central.' };

it('publishes a reviewed edition by a second person and falls back to the Organization locale', async () => {
  const { t, writer, editor, reader } = await world();
  const first = await saveArticleDraft(writer.ctx, draft);
  expect(await publishedArticles(reader.ctx, {})).toEqual([]);
  await expect(submitArticleForReview(writer.ctx, draft, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  const submitted = await submitArticleForReview(writer.ctx, draft, { expectedVersion: first.version });
  await expect(publishArticle(writer.ctx, draft)).rejects.toMatchObject({ code: 'no_permission' });
  const published = await expectAuditEvent(t, { action: 'services.article.published' }, () => publishArticle(editor.ctx, { ...draft, reviewBy: day('2026-12-01') }, { expectedVersion: submitted.version }));
  await expect(article(reader.ctx, { key: draft.key, locale: 'en' })).resolves.toMatchObject({ locale: 'pt-br', fallback: true, title: draft.title, versionId: published.versionId });
});

async function publishDraft(w: Awaited<ReturnType<typeof world>>, text = draft, reviewBy = day('2026-11-17'), validUntil?: LocalDate) {
  await saveArticleDraft(w.writer.ctx, text);
  await submitArticleForReview(w.writer.ctx, text);
  return publishArticle(w.editor.ctx, { ...text, reviewBy, validUntil });
}

it('keeps overdue guidance visible, hides expired editions and uses one lens for search and Service suggestions', async () => {
  const w = await world();
  await publishDraft(w, draft, day('2026-11-17'), day('2026-11-20'));
  await expect(setArticleSettings(w.writer.ctx, { key: draft.key, serviceKeys: ['services.talk_to_hr'] })).rejects.toMatchObject({ code: 'no_permission' });
  await setArticleSettings(w.editor.ctx, { key: draft.key, serviceKeys: ['services.talk_to_hr'] });
  w.clock.set(Instant.parse('2026-11-18T12:00:00Z'));
  expect(await publishedArticles(w.reader.ctx, { serviceKey: 'services.talk_to_hr' })).toHaveLength(1);
  expect(await publishedArticles(w.reader.ctx, { serviceKey: 'services.pay_question' })).toEqual([]);
  expect(await reviewItems(w.editor.ctx, {})).toMatchObject([{ key: draft.key, reason: 'review_due' }]);
  expect(await reviewItems(w.writer.ctx, {})).toEqual([]);
  expect((await search(w.reader.ctx, { text: 'orientacao', groups: ['services.articles'] })).groups).toMatchObject([{ hits: [{ title: draft.title }] }]);
  w.clock.set(Instant.parse('2026-11-21T12:00:00Z'));
  expect(await publishedArticles(w.reader.ctx, {})).toEqual([]);
  expect((await search(w.reader.ctx, { text: 'orientacao', groups: ['services.articles'] })).groups).toEqual([]);
});

it('treats Audience, stage and Desk membership as separate gates and hides retired content', async () => {
  const w = await world();
  await publishDraft(w);
  expect(await publishedArticles(w.preHire.ctx, {})).toEqual([]);
  await setArticleSettings(w.editor.ctx, { key: draft.key, stages: ['worker', 'pre_hire'] });
  expect(await publishedArticles(w.preHire.ctx, {})).toHaveLength(1);
  await setArticleSettings(w.editor.ctx, { key: draft.key, audience: { persons: [w.person.personId], exclusions: { persons: [w.person.personId] } } });
  expect(await publishedArticles(w.reader.ctx, {})).toEqual([]);
  await setArticleSettings(w.editor.ctx, { key: draft.key, readers: 'desk', audience: null });
  expect(await publishedArticles(w.preHire.ctx, {})).toEqual([]);
  expect(await publishedArticles(w.editor.ctx, {})).toHaveLength(1);
  await retireArticle(w.editor.ctx, { key: draft.key });
  await expect(article(w.editor.ctx, draft)).rejects.toMatchObject({ code: 'not_found' });
});

it('flags a changed Policy Document and negative feedback, deduplicates input and clears the flags on republication', async () => {
  const w = await world();
  await ensureDefaults(w.t.ctx);
  const policy = await createPolicy(w.writer.ctx, { legalEntityId: w.entity, title: 'Policy', text: 'Original', members: { list: [{ personId: w.person.personId, relationshipId: w.person.relationshipId }] } });
  await drainOutbox(w.t.ctx);
  const version = await publishDraft(w);
  await setArticleSettings(w.editor.ctx, { key: draft.key, policyIds: [policy.id] });
  const feedback = { ...version, helpful: false, comment: 'Please explain the first step.' };
  await expectAuditEvent(w.t, { action: 'services.article.feedback_recorded' }, () => articleFeedback(w.reader.ctx, feedback));
  await expect(articleFeedback(w.reader.ctx, feedback)).rejects.toMatchObject({ code: 'invalid_input' });
  await expectAuditEvent(w.t, { action: 'services.article.answered' }, () => markAnswered(w.reader.ctx, version));
  const changed = Instant.parse('2026-11-17T11:00:00Z');
  w.clock.set(changed);
  await publishPolicyVersion(w.writer.ctx, { policyId: policy.id, text: 'Revised', reason: 'Clarify process' });
  await drainOutbox(w.t.ctx);
  await drainOutbox(w.t.ctx);
  expect(await article(w.reader.ctx, draft)).toMatchObject({ policyChangedAt: changed, policyLinks: [{ title: 'Policy' }] });
  expect((await reviewItems(w.editor.ctx, {})).map(item => item.reason)).toEqual(['policy_changed', 'feedback']);
  w.clock.set(Instant.parse('2026-11-17T12:00:00Z'));
  await publishDraft(w);
  expect(await article(w.reader.ctx, draft)).toMatchObject({ policyChangedAt: null });
  expect(await reviewItems(w.editor.ctx, {})).toEqual([]);
  await expect(markAnswered(w.reader.ctx, version)).rejects.toMatchObject({ code: 'not_found' });
});
