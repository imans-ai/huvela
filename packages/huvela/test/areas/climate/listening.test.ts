import { describe, expect, it } from 'vitest';
import { commentsToReview, myInvitations, registerRounds, registerSpeakUpLink, roundResults, setCommentReviewers, speakUpDoors, startSuggestionBox, submitSuggestion, surveyRounds } from '../../../server/areas/climate';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant } from '../../../server/kernel/time';
import { accessAdministrator, expectAuditEvent, seen } from '../../support';
import { world } from './world';

describe('continuous listening', () => {
  it('takes one suggestion without making an invitation or giving the author a reply handle', async () => {
    const { t, production } = await world();
    const author = production[0]!.user!;
    const inbox = await speakUpDoors(author.ctx, {});
    expect(inbox.doors.map(door => door.kind)).toEqual(['hr', 'suggestion', 'ethics']);
    await expect(submitSuggestion(author.ctx, { text: 'A better break room' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await startSuggestionBox(t.ctx, { hrContact: 'rh@example.invalid', ethicsAddress: 'canal@example.invalid' });
    await expect(submitSuggestion(author.ctx, { text: '   ' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(author, { action: 'climate.suggestion.submitted' }, async () => {
      await expect(submitSuggestion(author.ctx, { text: 'A better break room', topic: 'facilities' }, { idempotencyKey: 'submit-one' })).resolves.toEqual({ accepted: true });
    });
    await expect(submitSuggestion(author.ctx, { text: 'Another suggestion' })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.climate.listening.errors.already_submitted',
    });
    await expect(submitSuggestion(author.ctx, { text: 'A better break room', topic: 'facilities' }, { idempotencyKey: 'submit-one' })).rejects.toMatchObject({
      i18nKey: 'huvela.climate.listening.errors.already_submitted',
    });
    expect(await myInvitations(author.ctx, {})).toEqual([]);
  }, 60_000);

  it('keeps fixed doors and substitutes the provider links when they are available', async () => {
    const { t, production } = await world();
    const author = production[0]!.user!;
    await startSuggestionBox(t.ctx, { hrContact: 'rh@example.invalid', ethicsAddress: 'canal@example.invalid' });
    expect((await speakUpDoors(author.ctx, {})).doors).toEqual([
      { kind: 'hr', href: null, address: 'rh@example.invalid' },
      { kind: 'suggestion', href: '/huvela/me/listening/suggest', address: null },
      { kind: 'ethics', href: null, address: 'canal@example.invalid' },
    ]);
    const stopHr = registerSpeakUpLink('hr', async () => ({ href: '/huvela/me/services' }));
    const stopEthics = registerSpeakUpLink('ethics', async () => ({ href: 'https://ethics.example.invalid/report' }));
    try {
      expect((await speakUpDoors(author.ctx, {})).doors.map(door => door.href)).toEqual([
        '/huvela/me/services', '/huvela/me/listening/suggest', 'https://ethics.example.invalid/report',
      ]);
    }
    finally {
      stopEthics();
      stopHr();
    }
  }, 60_000);

  it('releases only to reviewers, extends a thin window once and never pools separate windows', async () => {
    registerRounds();
    const { t, clock, production, sales } = await world();
    const reviewer = await t.asUser({ id: sales[0]!.user!.session.user.id }, { permissions: ['huvela.climate_comments.review'] });
    const admin = await accessAdministrator(t);
    const profile = (await listProfiles(admin.ctx, {})).find(entry => entry.key === 'climate.comment_reviewer')!;
    await seen(reviewer);
    await grantAccess(admin.ctx, { userId: reviewer.session.user.id, profileId: profile.id, justification: 'Review test', reason: 'Review test' });
    const box = await startSuggestionBox(t.ctx, {});
    await setCommentReviewers(t.ctx, { roundId: box.roundId, personIds: [sales[0]!.personId] });
    for (const [i, author] of production.entries()) {
      await submitSuggestion(author.user!.ctx, { text: `Improvement ${i}`, topic: 'processes' });
    }
    await expect(commentsToReview(reviewer.ctx, { roundId: box.roundId })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    clock.set(Instant.parse('2026-12-01T01:00:00Z'));
    await expectAuditEvent(t, { action: 'climate.round.closed' }, () => runDue(t.ctx));
    const queue = await commentsToReview(reviewer.ctx, { roundId: box.roundId });
    expect(queue.items).toHaveLength(10);
    expect(queue.topics).toContainEqual({ value: 'processes', percent: 100 });
    expect(JSON.stringify(queue)).not.toContain(production[0]!.personId);
    expect(queue.items.every(item => !('author' in item) && !('admissionId' in item) && !('topic' in item))).toBe(true);
    await expect(commentsToReview(t.ctx, { roundId: box.roundId })).rejects.toMatchObject({ code: 'no_access' });
    await expect(roundResults(t.ctx, { roundId: box.roundId })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(submitSuggestion(production[0]!.user!.ctx, { text: 'One in the next window' })).resolves.toEqual({ accepted: true });
    const next = (await surveyRounds(t.ctx, { surveyId: box.surveyId })).find(round => round.state === 'open')!;
    clock.set(Instant.parse('2027-01-01T01:00:00Z'));
    await expectAuditEvent(t, { action: 'climate.suggestion_window.extended' }, () => runDue(t.ctx));
    await expect(submitSuggestion(production[0]!.user!.ctx, { text: 'Still the same window' })).rejects.toMatchObject({ i18nKey: 'huvela.climate.listening.errors.already_submitted' });
    clock.set(Instant.parse('2027-02-01T01:00:00Z'));
    await runDue(t.ctx);
    expect(await surveyRounds(t.ctx, { surveyId: box.surveyId })).toContainEqual(expect.objectContaining({ id: next.id, state: 'insufficient' }));
    expect(await commentsToReview(reviewer.ctx, { roundId: next.id })).toMatchObject({ items: [], topics: [] });
  }, 60_000);
});
