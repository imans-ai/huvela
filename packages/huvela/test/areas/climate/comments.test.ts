import { describe, expect, it } from 'vitest';
import {
  SHIPPED_ITEMS, SHIPPED_TEMPLATES, advanceSharing, closeRound, commentSeparation, commentsToReview, forwardComment, myInvitations, openRound, releasedComments,
  registerCommentRetention, registerCommentSettings, reviewComment, scheduleRound, setCommentReviewers, setCommentSeparation, tagComment,
} from '../../../server/areas/climate';
import { getEthicsReferral, listEthicsReferrals, saveEthicsChannel } from '../../../server/areas/governance';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { submitAnswers } from '../../../server/kernel/questionnaire';
import { runDue } from '../../../server/kernel/scheduler';
import { accessAdministrator, expectAuditEvent, grantFor, seen } from '../../support';
import { EVERYONE, PRODUCTION, days, window, world } from './world';

const REVIEW = 'huvela.climate_comments.review';
const READ = 'huvela.climate_results.read';
const MANAGE = 'huvela.climate.manage';

describe('anonymous Round comments', () => {
  it('defaults to strict separation and audits the versioned Organization setting', async () => {
    registerCommentSettings();
    const { t } = await world();
    expect(await commentSeparation(t.ctx, {})).toEqual({ strict: true, version: 0 });
    await expectAuditEvent(t, { action: 'climate.comment_separation.changed' }, () => setCommentSeparation(t.ctx, { strict: false }, { expectedVersion: 0 }));
    expect(await commentSeparation(t.ctx, {})).toEqual({ strict: false, version: 1 });
    await expect(setCommentSeparation(t.ctx, { strict: true }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('guards originals, audits decisions, and discloses only reviewed renditions to whole-Round readers', async () => {
    const w = await world();
    const { t } = w;
    const admin = await accessAdministrator(t);
    const profile = (await listProfiles(admin.ctx, {})).find(entry => entry.key === 'climate.comment_reviewer')!;
    const reviewer = await t.asUser({ id: w.sales[0]!.user!.session.user.id }, { permissions: [REVIEW] });
    const opener = await t.asUser({ id: w.sales[1]!.user!.session.user.id }, { permissions: [REVIEW, MANAGE, 'huvela.audiences.use'] });
    const head = await t.asUser({ id: w.production[0]!.user!.session.user.id }, { permissions: [REVIEW] });
    w.t.people.setUnitHead(PRODUCTION, w.production[0]!.relationshipId);
    for (const user of [reviewer, opener, head]) {
      await seen(user);
      await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, justification: 'Review test', reason: 'Review test' });
    }
    const round = await scheduleRound(t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) });
    const opened = await openRound(opener.ctx, { roundId: round.id });
    const input = { roundId: round.id };
    await expect(setCommentReviewers(t.ctx, { ...input, personIds: [w.sales[1]!.personId] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(setCommentReviewers(t.ctx, { ...input, personIds: [w.production[0]!.personId] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await setCommentReviewers(t.ctx, { ...input, personIds: [w.sales[0]!.personId] });
    await expect(commentsToReview(reviewer.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const items = SHIPPED_TEMPLATES.find(template => template.key === 'general_climate')!.content.elements;
    for (const [index, member] of w.production.entries()) {
      const [invitation] = await myInvitations(member.user!.ctx, {});
      const scores = Object.fromEntries(items.flatMap(item => item.kind !== 'bank'
        ? []
        : [[
            `b_${item.key.replace(/^bank\./, '').replaceAll('.', '_')}`,
            SHIPPED_ITEMS.find(entry => entry.key === item.key)?.type === 'nps' ? 5 + index % 4 : 2 + index % 4,
          ]]));
      await submitAnswers(member.user!.ctx, { admissionId: invitation!.admissionId, answers: { ...scores, x_improve: `Original ${String(9 - index)}` } });
    }
    w.clock.advance(days(14));
    await closeRound(t.ctx, input, { expectedVersion: opened.version });
    await expect(commentsToReview(opener.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    const queue = await commentsToReview(reviewer.ctx, input);
    expect(queue.items.map(item => item.original)).toEqual(Array.from({ length: 10 }, (_, i) => `Original ${i}`));
    for (const member of w.production) expect(JSON.stringify(queue)).not.toContain(member.personId);

    const [first, second, third, fourth] = queue.items;
    await expect(reviewComment(reviewer.ctx, { ...input, ref: first!.ref, status: 'redacted', rendition: 'No marker' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(t, { action: 'climate.comment.reviewed' }, () => reviewComment(reviewer.ctx, { ...input, ref: first!.ref, status: 'redacted', rendition: 'Original […]' }, { expectedVersion: 0 }));
    await expect(reviewComment(reviewer.ctx, { ...input, ref: first!.ref, status: 'released' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    await reviewComment(reviewer.ctx, { ...input, ref: second!.ref, status: 'withheld', reason: 'identifies_other' });
    await expect(reviewComment(reviewer.ctx, { ...input, ref: second!.ref, status: 'released' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'comment_withheld' } });
    for (const entry of [third!, fourth!]) await reviewComment(reviewer.ctx, { ...input, ref: entry.ref, status: 'released' });
    for (const entry of [first!, third!, fourth!]) await tagComment(reviewer.ctx, { ...input, ref: entry.ref, themes: ['workload'], tags: ['private tag'] });

    const handler = await t.asUser({ id: 'ethics-handler' }, { permissions: ['huvela.ethics.handle'] });
    const address = 'ethics@example.invalid';
    await saveEthicsChannel(handler.ctx, { receiving: true, address });
    await expectAuditEvent(t, { action: 'climate.comment.forwarded' }, () => forwardComment(reviewer.ctx, { ...input, ref: second!.ref }));
    await forwardComment(reviewer.ctx, { ...input, ref: second!.ref });
    const { items: referrals } = await listEthicsReferrals(handler.ctx, {});
    expect(referrals).toHaveLength(1);
    expect(await getEthicsReferral(handler.ctx, { id: referrals[0]!.id })).toMatchObject({ sourceArea: 'climate', sourceRecord: null, reporterShared: false, text: 'Original 1' });

    const reader = await t.asUser({ id: 'comments-reader' }, { permissions: [READ] });
    const partial = await t.asUser({ id: 'comments-partial' }, { permissions: [READ, 'huvela.climate_results.team'] });
    await grantFor(t, reader, { capabilities: [READ], dataClasses: [] });
    await grantFor(t, partial, { capabilities: [READ], dataClasses: [], unitIds: [PRODUCTION] });
    await expect(releasedComments(reader.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    await grantFor(t, t, { capabilities: [READ, MANAGE], dataClasses: [] });
    await advanceSharing(t.ctx, { ...input, stage: 'leadership' }, { expectedVersion: 1 });
    await expect(releasedComments(partial.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    const published = await releasedComments(reader.ctx, input);
    expect(published.items.map(item => item.text).sort()).toEqual(['Original 2', 'Original 3', 'Original […]']);
    expect(published.withheld).toBe(1);
    expect(published.themes).toEqual([{ theme: 'workload', count: 3 }]);
    expect(JSON.stringify(published)).not.toContain('private tag');
    expect((await commentsToReview(reviewer.ctx, input)).items[0]?.original).toBe('Original 0');
    w.clock.advance(days(180));
    expect((await commentsToReview(reviewer.ctx, input)).items.every(item => item.original === null)).toBe(true);
    const restoreRetention = registerCommentRetention();
    try {
      await expectAuditEvent(t, { action: 'questionnaire.text.disposed' }, () => runDue(t.ctx));
    }
    finally { restoreRetention(); }
    expect(await releasedComments(reader.ctx, input)).toEqual(published);
  });
});
