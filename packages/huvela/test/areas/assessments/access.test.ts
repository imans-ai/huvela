/**
 * Who reads an assessment result, as data (ADR 0133): the Person, the recipient of an active Result
 * Share and the professional of a supervised Application, and nobody else. A Grant over everyone
 * with every class and every assessments Permission, the reporting line, a registered professional
 * of another Application and a former recipient get no score from any operation of the entry point.
 * Campaign totals below ten invited show nothing. The routes run the shared access-case matrix.
 */
import { describe, expect, it } from 'vitest';
import * as entry from '../../../server/areas/assessments';
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, ASSESSMENTS_USE, SHIPPED_CODE, campaignTotals, campaigns, catalogue, complete, instruments, makeAvailable, myApplications,
  myResult, notice, offer, professionalResult, professionalWorklist, professionals, recordTranslationReview, registerProfessional, resultLink, revokeShare, share,
  sharedResult, sharedWithMe, start,
} from '../../../server/areas/assessments';
import { defaults as assessmentsDefaults } from '../../../server/areas/assessments/defaults';
import { SHIPPED_DEFINITION } from '../../../server/areas/assessments/shipped';
import myResultRoute from '../../../server/api/huvela/ui/assessments/results/[resultId].get';
import sharedResultRoute from '../../../server/api/huvela/ui/assessments/shared/[shareId].get';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('assessments', assessmentsDefaults);

const SINCE = LocalDate.parse('2024-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const ANSWERS = Object.fromEntries(SHIPPED_DEFINITION.items.map((item, index) => [item.id, (index % 5) + 1]));
const EVERY_PERMISSION = [ASSESSMENTS_USE, ASSESSMENTS_MANAGE, ASSESSMENTS_APPLY];

let users = 0;

async function available(t: TestContext): Promise<Id> {
  await ensureDefaults(t.ctx);
  const shipped = (await instruments(t.ctx, {})).find(item => item.code === SHIPPED_CODE)!;
  if (shipped.state !== 'available') {
    await recordTranslationReview(t.ctx, { instrumentId: shipped.id, locale: 'en', reviewers: ['Reviewer One', 'Reviewer Two'], reviewedOn: TODAY });
    await makeAvailable(t.ctx, { id: shipped.id });
  }
  return shipped.id;
}

async function personIn(t: TestContext, legalEntityId: Id, name: string, options: { managerId?: Id; permissions?: readonly string[] } = {}) {
  const relationship = t.people.addRelationship({ name, legalEntityId, start: SINCE, managerId: options.managerId ?? null });
  users += 1;
  const user = await t.asUser({ id: `reader-${users}` }, { permissions: (options.permissions ?? [ASSESSMENTS_USE]) as never });
  await linkFor(t, user, relationship.personId);
  return { ...relationship, user };
}

async function take(user: TestContext, instrumentId: Id) {
  const shown = await notice(user.ctx, { instrumentId, locale: 'en' });
  const started = await start(user.ctx, { instrumentId, locale: 'en', notice: { hash: shown.hash, confirmed: true } });
  return complete(user.ctx, { applicationId: started.id, answers: ANSWERS });
}

/** Whether a value anywhere holds a factor line or a score. */
const revealsScores = (value: unknown): boolean => /"score":\s*\d|"scores":\s*\[\s*\{|"position":/.test(JSON.stringify(value ?? null));

/** Every operation of the entry point, so that a new one is a decision about its read path. */
const OPERATIONS = Object.entries(entry)
  .filter(([, value]) => typeof value === 'function' && 'operation' in value)
  .map(([name, value]) => [name, (value as unknown as { kind: string }).kind] as const)
  .sort(([a], [b]) => a.localeCompare(b));

describe('the read paths of a result', () => {
  it('are three, and every operation of the entry point is listed here', () => {
    expect(OPERATIONS).toEqual([
      ['accept', 'command'],
      ['applicationToAnswer', 'query'],
      ['campaigns', 'query'],
      ['campaignTotals', 'query'],
      ['catalogue', 'query'],
      ['complete', 'command'],
      ['createProfessional', 'command'],
      ['decline', 'command'],
      ['deleteMyResult', 'command'],
      ['instruments', 'query'],
      ['makeAvailable', 'command'],
      ['myApplications', 'query'],
      // The Person's own: the self rule only.
      ['myResult', 'query'],
      ['notice', 'query'],
      ['offer', 'command'],
      // The professional of the Application: their Involvement Rule only.
      ['professionalResult', 'query'],
      ['professionals', 'query'],
      ['professionalWorklist', 'query'],
      ['recordClassification', 'command'],
      ['recordExternalResult', 'command'],
      ['recordFeedbackSession', 'command'],
      ['recordTranslationReview', 'command'],
      ['registerProfessional', 'command'],
      ['releaseResult', 'command'],
      ['resultLink', 'query'],
      ['revokeShare', 'command'],
      ['saveDraft', 'command'],
      ['saveInstrument', 'command'],
      ['saveReflection', 'command'],
      ['share', 'command'],
      // The recipient of an active Result Share: its Involvement Rule only.
      ['sharedResult', 'command'],
      ['sharedWithMe', 'query'],
      ['start', 'command'],
      ['suspendInstrument', 'command'],
    ]);
  });

  it('give no score to a Grant over everyone, the reporting line, another professional or a former recipient', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const instrumentId = await available(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const manager = await personIn(t, legalEntityId!, 'Gil Gestor', { permissions: EVERY_PERMISSION });
    const ana = await personIn(t, legalEntityId!, 'Ana Teste', { managerId: manager.relationshipId });
    const done = await take(ana.user, instrumentId);
    const hr = await personIn(t, legalEntityId!, 'Helena RH', { permissions: EVERY_PERMISSION });
    await grantFor(t, hr.user, { capabilities: EVERY_PERMISSION });
    await grantFor(t, manager.user, { capabilities: EVERY_PERMISSION });
    await registerProfessional(t.ctx, { personId: hr.personId, council: 'CRP', region: '00', number: '00000-TESTE', verifiedOn: TODAY });
    const former = await personIn(t, legalEntityId!, 'Beto Ex-destinatário');
    const ended = await share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: former.personId } });
    await revokeShare(ana.user.ctx, { shareId: ended.id });
    const campaign = await offer(t.ctx, { instrumentId, personIds: [hr.personId, former.personId] });
    const applicationId = (await myApplications(ana.user.ctx, {}))[0]!.id;

    for (const reader of [hr, manager, former]) {
      const ctx = reader.user.ctx;
      await expect(myResult(ctx, { resultId: done.resultId })).rejects.toMatchObject({ code: 'not_found' });
      await expect(sharedResult(ctx, { shareId: ended.id })).rejects.toMatchObject({ code: 'not_found' });
      expect(await resultLink(ctx, { resultId: done.resultId })).toEqual({ resultId: done.resultId, to: null });
      const answers = [
        await myApplications(ctx, {}),
        await sharedWithMe(ctx, {}),
        await catalogue(ctx, {}),
      ];
      if (reader !== former) {
        await expect(professionalResult(ctx, { applicationId })).rejects.toMatchObject({ code: expect.stringMatching(/^(not_found|no_access)$/) });
        answers.push(await instruments(ctx, {}), await campaigns(ctx, {}), await campaignTotals(ctx, { campaignId: campaign.id }), await professionals(ctx, {}), await professionalWorklist(ctx, {}));
      }
      for (const answer of answers) {
        expect(revealsScores(answer)).toBe(false);
        expect(JSON.stringify(answer)).not.toContain(done.resultId);
      }
    }
    // The three paths do give it.
    expect(revealsScores(await myResult(ana.user.ctx, { resultId: done.resultId }))).toBe(true);
    const active = await share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: former.personId } });
    expect(revealsScores(await sharedResult(former.user.ctx, { shareId: active.id }))).toBe(true);
    expect(await resultLink(former.user.ctx, { resultId: done.resultId })).toEqual({ resultId: done.resultId, to: `/huvela/me/assessments/shared?share=${active.id}` });
  });

  it('hides a campaign\'s totals below ten invited', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const instrumentId = await available(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const people: Id[] = [];
    for (let index = 0; index < 9; index += 1) people.push(t.people.addRelationship({ name: `Pessoa ${index}`, legalEntityId: legalEntityId!, start: SINCE }).personId);
    const small = await offer(t.ctx, { instrumentId, personIds: people });
    expect(small.totals).toEqual({ shown: false, minimum: 10 });
    expect(JSON.stringify(small)).not.toMatch(/invited"|completion/);
  });
});

/** A result of the arranging user's own Person, in `t`'s Organization. */
async function ownResult(t: TestContext) {
  const instrumentId = await available(t);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const relationship = t.people.addRelationship({ name: 'Ana Teste', legalEntityId: legalEntityId!, start: SINCE });
  await linkFor(t, t, relationship.personId);
  return { instrumentId, legalEntityId: legalEntityId!, done: await take(t, instrumentId) };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/assessments/results/[resultId]',
  route: myResultRoute,
  arrange: async (t) => {
    const { done } = await ownResult(t);
    return { params: { resultId: done.resultId } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/assessments/shared/[shareId]',
  route: sharedResultRoute,
  arrange: async (t) => {
    const { done, legalEntityId } = await ownResult(t);
    const colleague = t.people.addRelationship({ name: 'Bia Colega', legalEntityId, start: SINCE });
    const given = await share(t.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: colleague.personId } });
    return { params: { shareId: given.id } };
  },
});
