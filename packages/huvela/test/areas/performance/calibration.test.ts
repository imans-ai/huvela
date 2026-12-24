import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  PERFORMANCE_CALIBRATE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, board, concludeSession, cycleReviews, form, matrix, openCalibrationChange,
  openSession, publishMatrix, publishPotentialScale, recordDecision, releaseReview, review, saveSession, sendBack, submitConclusion, submitForm, waiveCalibration,
} from '../../../server/areas/performance';
import { createProfile, openBreakGlass } from '../../../server/kernel/access';
import { accessLog } from '../../../server/kernel/audit/schema';
import { myNotifications } from '../../../server/kernel/notifications';
import type { Id } from '../../../server/kernel/ids';
import { expectAuditEvent, grantFor } from '../../support';
import { type World, answersFor, definition180, en, formOf, launchedCycle, publishedTemplate, world } from './world';

async function ready(w: World, reviewId: Id, self: boolean) {
  for (const member of self ? [w.ana, w.manager] : [w.manager]) {
    const raterId = await formOf(member, reviewId);
    const opened = await form(member.user!.ctx, { raterId });
    await submitForm(member.user!.ctx, { raterId, answers: answersFor(opened.form, 4) });
  }
  return conclude(w, reviewId);
}

async function conclude(w: World, reviewId: Id) {
  const actor = w.manager.user!.ctx;
  const view = await review(actor, { reviewId });
  return submitConclusion(actor, {
    reviewId, summary: 'Steady work throughout the year.', decidedRating: 'meets', justification: 'Based on the work observed.',
    potential: { rating: 'grow', answers: { agility: 2 }, justification: 'Took on a broader brief.' },
  }, { expectedVersion: view.version });
}

async function arrange() {
  const w = await world();
  const facilitator = await w.member('Dora Facilitadora', { permissions: [PERFORMANCE_CALIBRATE, PERFORMANCE_VIEW, 'huvela.talent.read'] });
  const participant = await w.member('Paulo Participante', { permissions: [PERFORMANCE_PARTICIPATE, 'huvela.talent.read'] });
  await grantFor(w.t, facilitator.user!, { capabilities: [PERFORMANCE_CALIBRATE, PERFORMANCE_VIEW, 'huvela.talent.read'], dataClasses: ['performance', 'employment', 'talent'] });
  const potentialScale = await publishPotentialScale(w.t.ctx, { name: en('Potential'), labels: [{ code: 'steady', name: en('Steady') }, { code: 'grow', name: en('Growth') }] });
  const columns = [{ code: 'solid', name: en('Solid'), labels: ['below', 'meets'] }, { code: 'strong', name: en('Strong'), labels: ['exceeds'] }];
  const rows = [{ code: 'steady', name: en('Steady'), labels: ['steady'] }, { code: 'grow', name: en('Growth'), labels: ['grow'] }];
  const definition = await publishMatrix(w.t.ctx, {
    name: en('Talent grid'), definition: { columns, rows, cells: columns.flatMap(column => rows.map(row => ({ column: column.code, row: row.code, name: en(`${column.code}-${row.code}`) }))) },
  });
  const base = definition180(w.scaleId);
  const version = await publishedTemplate(w, 'with-talent', { ...base, calibration: 'required', potentialScaleId: potentialScale.id, matrixId: definition.id,
    sections: [...base.sections, { id: 'potential', instrument: 'potential', title: en('Potential'), items: [{ id: 'agility', text: en('Learning agility') }] }] });
  const cycleId = await launchedCycle(w, version, [w.ana.relationshipId, w.bruno.relationshipId]);
  const reviews = await cycleReviews(w.t.ctx, { cycleId });
  const ana = reviews.find(item => item.personId === w.ana.personId)!.id;
  const bruno = reviews.find(item => item.personId === w.bruno.personId)!.id;
  return { w, facilitator, participant, cycleId, ana, bruno };
}

describe('calibration and Talent Placement', () => {
  it('keeps the decision trail, opens access only for the session, and derives placement from the released label', async () => {
    const { w, facilitator, participant, cycleId, ana } = await arrange();
    const hr = facilitator.user!.ctx;
    const rm = w.manager.user!.ctx;
    const viewer = participant.user!.ctx;
    expect((await ready(w, ana, true)).state).toBe('calibrating');
    await expect(releaseReview(rm, { reviewId: ana })).rejects.toMatchObject({ details: { rule: 'review_not_ready' } });
    await expect(saveSession(hr, { cycleId, name: 'Conflict', reviewIds: [ana], participants: [w.ana.personId] })).rejects.toMatchObject({ details: { rule: 'calibration_conflict' } });
    const draft = await saveSession(hr, { cycleId, name: 'Operations', reviewIds: [ana], participants: [participant.personId], guideline: { below: 20, meets: 50, exceeds: 30 } });
    await expect(board(viewer, { sessionId: draft.id })).rejects.toMatchObject({ code: 'not_found' });
    const opened = await openSession(hr, { sessionId: draft.id }, { expectedVersion: draft.version });
    await expect(board(w.ana.user!.ctx, { sessionId: draft.id })).rejects.toMatchObject({ code: 'not_found' });
    const input = { sessionId: draft.id, reviewId: ana, field: 'overall' as const, newValue: 'exceeds', proposedBy: participant.personId, justification: 'Observed broader impact.' };
    await expect(recordDecision(hr, { ...input, justification: ' ' }, { expectedVersion: opened.version })).rejects.toMatchObject({ code: 'invalid_input' });
    const decided = await expectAuditEvent(w.t, { action: 'performance.calibration.decision_recorded' }, () => recordDecision(hr, input, { expectedVersion: opened.version }));
    await expect(recordDecision(hr, input, { expectedVersion: opened.version })).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await board(viewer, { sessionId: draft.id })).reviews).toMatchObject([{
      id: ana, decided: 'meets', overall: 'exceeds', talent: { potential: 'grow', trail: [{ previous: 'meets', value: 'exceeds', reason: input.justification, proposedBy: participant.personId }] },
    }]);
    expect((await board(hr, { sessionId: draft.id })).distribution.at(-1)).toMatchObject({ code: 'exceeds', count: 1, actual: 100, guideline: 30 });
    await concludeSession(hr, { sessionId: draft.id }, { expectedVersion: decided.version });
    await expect(board(viewer, { sessionId: draft.id })).rejects.toMatchObject({ code: 'not_found' });
    const finished = (items: Awaited<ReturnType<typeof myNotifications>>['items']) => items.filter(item => item.type === 'performance.calibration_finished');
    expect(finished((await myNotifications(rm, {})).items)).toMatchObject([{ params: { count: 1 } }]);
    expect(finished((await myNotifications(viewer, {})).items)).toHaveLength(0);
    expect(finished((await myNotifications(w.ana.user!.ctx, {})).items)).toHaveLength(0);
    const before = await review(rm, { reviewId: ana });
    await expect(releaseReview(rm, { reviewId: ana }, { expectedVersion: before.version })).rejects.toMatchObject({ details: { rule: 'calibration_not_opened' } });
    await openCalibrationChange(rm, { reviewId: ana }, { expectedVersion: before.version });
    await releaseReview(rm, { reviewId: ana }, { expectedVersion: before.version });
    expect((await matrix(hr, { cycleId }))[0]?.entries).toMatchObject([{ reviewId: ana, placement: { state: 'placed', column: 'strong', row: 'grow' } }]);
    expect(await review(w.ana.user!.ctx, { reviewId: ana })).toMatchObject({ potential: null, calibration: null, potentialRecorded: true, result: { content: { finalRating: { code: 'exceeds' } } } });
  }, 90_000);

  it('returns a Conclusion and waives the next revision without treating it as calibrated', async () => {
    const { w, facilitator, cycleId, bruno } = await arrange();
    const hr = facilitator.user!.ctx;
    const rm = w.manager.user!.ctx;
    await ready(w, bruno, false);
    const draft = await saveSession(hr, { cycleId, name: 'Operations', reviewIds: [bruno] });
    const opened = await openSession(hr, { sessionId: draft.id }, { expectedVersion: draft.version });
    const returned = await sendBack(hr, { sessionId: draft.id, reviewId: bruno, reason: 'Add an example.' }, { expectedVersion: opened.version });
    expect(await review(rm, { reviewId: bruno })).toMatchObject({ state: 'concluding', conclusionState: 'returned', calibration: { returnedReason: 'Add an example.' } });
    await concludeSession(hr, { sessionId: draft.id }, { expectedVersion: returned.version });
    await conclude(w, bruno);
    const view = await review(rm, { reviewId: bruno });
    await waiveCalibration(hr, { reviewId: bruno, reason: 'No session available before release.' }, { expectedVersion: view.version });
    expect(await review(rm, { reviewId: bruno })).toMatchObject({ state: 'ready', calibration: { waived: true, needsOpening: false, changed: false } });
  });

  it.each(['grant naming talent', 'grant without talent code', 'break-glass'] as const)('projects talent and summaries under %s', async (mode) => {
    const { w, facilitator, cycleId, ana } = await arrange();
    const rm = w.manager.user!.ctx;
    await ready(w, ana, true);
    const view = await review(rm, { reviewId: ana });
    await waiveCalibration(facilitator.user!.ctx, { reviewId: ana, reason: 'No session available.' }, { expectedVersion: view.version });
    await releaseReview(rm, { reviewId: ana }, { expectedVersion: view.version + 1 });
    const user = await w.t.asUser({ id: 'talent-reviewer' }, { permissions: 'all' });
    const capabilities = mode === 'grant without talent code' ? [PERFORMANCE_VIEW] : [PERFORMANCE_VIEW, 'huvela.talent.read'];
    const dataClasses = ['performance', 'employment', 'talent'] as const;
    if (mode === 'break-glass') {
      const profile = await createProfile(w.t.ctx, { name: 'Performance glass', capabilities, dataClasses });
      await openBreakGlass(user.ctx, { profileId: profile.id, reason: 'Review incident.' });
    }
    else await grantFor(w.t, user, { capabilities, dataClasses });
    const shown = await review(user.ctx, { reviewId: ana });
    const placements = await matrix(user.ctx, { cycleId });
    expect(Boolean(shown.potential)).toBe(mode === 'grant naming talent');
    expect(placements.length).toBe(mode === 'grant naming talent' ? 1 : 0);
    if (mode === 'break-glass') expect(shown).toMatchObject({ result: null, computed: null, conclusion: null, managerAnswers: null, resultSummary: { finalRating: { code: 'meets' } } });
    const logs = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.actorId, 'talent-reviewer')));
    expect(logs.some(row => row.dataClass === 'talent')).toBe(mode === 'grant naming talent');
  });
});
