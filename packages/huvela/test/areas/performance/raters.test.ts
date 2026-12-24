import { describe, expect, it } from 'vitest';
import {
  acknowledgeNotice, confirmRaters, cycleReviews, declineRating, form, proposeRaters, redactComment, removeRater, review, saveAnswers, submitForm,
} from '../../../server/areas/performance';
import { expectAuditEvent, grantFor } from '../../support';
import { answersFor, definition180, formOf, launchedCycle, publishedTemplate, world } from './world';

describe('anonymous 360 input', () => {
  it('gates the form and releases one cut, without showing the reviewee who answered', async () => {
    const w = await world();
    const peers = await Promise.all([1, 2, 3, 4].map(n => w.member(`Peer ${n}`, { managerId: w.manager.relationshipId })));
    const report = await w.member('Direct report', { managerId: w.ana.relationshipId });
    const definition = definition180(w.scaleId);
    const template = await publishedTemplate(w, 'leadership-360', { ...definition, relations: ['self', 'manager', 'peer', 'report'],
      sections: definition.sections.map(section => section.instrument === 'overall' ? section : { ...section, answeredBy: { ...section.answeredBy, peer: 1, report: 2 } }),
    });
    const cycleId = await launchedCycle(w, template, [w.ana.relationshipId]);
    const [row] = await cycleReviews(w.t.ctx, { cycleId });
    const reviewId = row!.id;
    const self = w.ana.user!.ctx;
    const manager = w.manager.user!.ctx;
    const hr = await w.member('HR moderator', { permissions: ['huvela.performance.view', 'huvela.performance.moderate'] });
    await grantFor(w.t, hr.user!, { capabilities: ['huvela.performance.view', 'huvela.performance.moderate'] });
    const initial = await review(self, { reviewId });
    expect(initial.state).toBe('nominating');
    await expect(proposeRaters(self, { reviewId, nominees: [{ personId: report.personId, relation: 'peer' }] }, { expectedVersion: initial.version })).rejects.toMatchObject({ code: 'invalid_input' });
    await proposeRaters(self, { reviewId, nominees: peers.map(peer => ({ personId: peer.personId, relation: 'peer' })) }, { expectedVersion: initial.version });
    await expect(confirmRaters(manager, { reviewId }, { expectedVersion: initial.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const nominations = await review(manager, { reviewId });
    const removed = nominations.nominations!.rows.find(entry => entry.displayName === 'Peer 4')!;
    await removeRater(manager, { raterId: removed.id }, { expectedVersion: removed.version });
    await confirmRaters(manager, { reviewId }, { expectedVersion: nominations.version });
    const id = await formOf(peers[0]!, reviewId);
    const peer = peers[0]!.user!.ctx;
    await expect(form(self, { raterId: id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await form(peer, { raterId: id })).form.sections).toEqual([]);
    await expect(submitForm(peer, { raterId: id, answers: {} })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(saveAnswers(peer, { raterId: id, answers: {}, expectedVersion: 0 })).rejects.toMatchObject({ code: 'domain_rule_violated' });

    for (const member of [peers[0]!, peers[1]!, report]) {
      const raterId = await formOf(member, reviewId);
      const actor = member.user!.ctx;
      await acknowledgeNotice(actor, { raterId });
      const screen = await form(actor, { raterId });
      await submitForm(actor, { raterId, answers: { ...answersFor(screen.form, 3), results__notes: `Fictional feedback ${member === report ? 'C' : member === peers[0] ? 'A' : 'B'}` } });
      expect((await form(actor, { raterId })).submitted).toBeNull();
    }
    const declineId = await formOf(peers[2]!, reviewId);
    await declineRating(peers[2]!.user!.ctx, { raterId: declineId, reason: 'workload' });
    const during = await review(hr.user!.ctx, { reviewId });
    expect(during.anonymous).toBeNull();
    expect(during.nominations!.rows.filter(entry => entry.state === 'submitted')).toHaveLength(3);
    expect(during.nominations!.rows.find(entry => entry.id === declineId)?.declineReason).toBe('workload');
    const own = await review(self, { reviewId });
    expect(own.nominations!.answered).toBe(3);
    expect(own.nominations!.rows.map(entry => entry.state).sort()).toEqual(['confirmed', 'confirmed', 'confirmed', 'not_included']);
    const answered = during.nominations!.rows.find(entry => entry.id === id)!;
    await expect(removeRater(manager, { raterId: id }, { expectedVersion: answered.version })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    for (const member of [w.ana, w.manager]) {
      const raterId = await formOf(member, reviewId);
      const screen = await form(member.user!.ctx, { raterId });
      await submitForm(member.user!.ctx, { raterId, answers: answersFor(screen.form, 3) });
    }
    const closed = await review(manager, { reviewId });
    expect(closed.state).toBe('concluding');
    expect(closed.anonymous).toMatchObject({ cut: 'pooled', groups: [{ relations: ['peer', 'report'], responses: 3 }] });
    expect((await review(self, { reviewId })).anonymous).toBeNull();
    const texts = closed.anonymous!.texts;
    expect(texts).toHaveLength(3);
    expect(texts.map(entry => entry.handle)).toEqual(texts.map(entry => entry.handle).sort());
    expect(texts.every(entry => Object.keys(entry).sort().join(',') === 'handle,item,text')).toBe(true);
    await expect(redactComment(manager, { reviewId, handle: texts[0]!.handle, reason: 'Inappropriate personal detail' })).rejects.toMatchObject({ code: 'no_permission' });
    await expectAuditEvent(w.t, { action: 'performance.comment.redacted', subject: { id: reviewId, personId: null } }, () =>
      redactComment(hr.user!.ctx, { reviewId, handle: texts[0]!.handle, reason: 'Inappropriate personal detail' }));
    expect((await review(manager, { reviewId })).anonymous!.texts).toEqual(texts.slice(1));
  });
});
