/**
 * Operation group `rounds` of the `climate` area through its entry point (ADR 0130, ADR 0131 as
 * amended by ADR 0171): the preview with Survey Coverage, Reporting Groups and the forecast;
 * scheduling, opening with the Audience version and cohort stored, closing with one Release,
 * cancelling; the guards; typed errors and audit events; and the anonymity properties: no read
 * returns a person key with an answer, no admission status is readable, and no cell below its
 * minimum leaves `disclosure`.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  cancelRound, closeRound, myInvitations, openRound, pauseSeries, previewAudience, roundProgress, saveSeries, scheduleRound, surveyRounds,
} from '../../../server/areas/climate';
import { climateReportingGroup, climateRound, climateRoundAudience } from '../../../server/areas/climate/rounds/schema';
import { catalogue, evaluateBoard } from '../../../server/kernel/analytics';
import type { Id } from '../../../server/kernel/ids';
import { admissionStatus, readRelease, submitAnswers } from '../../../server/kernel/questionnaire';
import { questionnaireBuffer } from '../../../server/kernel/questionnaire/schema';
import { Instant, TimeZone } from '../../../server/kernel/time';
import { expectAuditEvent, grantFor } from '../../support';
import { EVERYONE, MAINTENANCE, type Member, PLANT, PRODUCTION, QUALITY, SALES, VIEW, type World, days, window, world } from './world';

const draft = (w: World, extra: Record<string, unknown> = {}) => ({
  surveyId: w.annual.id,
  identityMode: 'anonymous' as const,
  audience: EVERYONE,
  dimensions: ['unit_top', 'reporting_group'],
  unitLevel: 1,
  ...extra,
});

/** A Round of the general climate survey, opened now to every employee, broken down at the plant level. */
async function openedRound(w: World, extra: Record<string, unknown> = {}) {
  const scheduled = await scheduleRound(w.t.ctx, { ...draft(w, extra), ...window(w) });
  return openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version });
}

/** Answers as each member with a Host User, a scale point for every item and a comment from some. */
async function answerAs(members: readonly Member[], answers: (n: number) => Record<string, unknown>) {
  let n = 0;
  for (const member of members) {
    if (!member.user) continue;
    n += 1;
    const [invitation] = await myInvitations(member.user.ctx, {});
    if (!invitation) continue;
    await submitAnswers(member.user.ctx, { admissionId: invitation.admissionId, answers: answers(n) as never });
  }
}

const scale = (point: number) => ({ b_workload_1: point, b_workload_2: point, b_manager_1: point, b_enps_1: 8 });

describe('previewing a Round', () => {
  it('counts those in scope, reachable and not, forms the Reporting Groups and forecasts suppression, writing nothing', async () => {
    const w = await world();
    const preview = await previewAudience(w.t.ctx, { roundDraft: draft(w) });
    // 30 employees: the contractor is never asked in an anonymous Round; three operators have no Host User.
    expect(preview.coverage).toEqual({ inScope: 30, reachable: 27, coverage: 90, representative: true });
    expect(preview.notReachable).toEqual({ noUser: 3, fatigue: 0 });
    expect(preview.minimum).toBe(5);
    expect(preview.reportingGroupMinimum).toBe(7);
    const plantGroups = preview.groups.filter(group => group.unitTopId === PLANT);
    expect(plantGroups.map(group => [group.members.map(member => member.id).sort(), group.residual, group.admitted])).toEqual([
      [[PRODUCTION], false, 10],
      [[MAINTENANCE, QUALITY, 'direct'].sort(), true, 8],
    ]);
    expect(preview.unitTops).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: PLANT, admitted: 18, breakdown: true }),
      expect.objectContaining({ id: SALES, admitted: 9, breakdown: true }),
    ]));
    expect(preview.forecast).toHaveLength(10);
    const sixty = preview.forecast.find(point => point.participation === 60)!;
    expect(sixty.hidden).toBeGreaterThan(0);
    expect(preview.forecast.find(point => point.participation === 100)!.hidden).toBe(0);
    expect(preview.refusal).toBeNull();
    expect(await w.t.db.select().from(climateRound)).toEqual([]);
    expect(JSON.stringify(preview)).not.toContain(w.production[0]!.personId);
  });

  it('gives a small audience the total only, and refuses to open under the minimum', async () => {
    const w = await world();
    const few = { groups: [[{ kind: 'unit', values: [MAINTENANCE, QUALITY], descendants: true }]], persons: [], exclusions: { groups: [], persons: [] } };
    const preview = await previewAudience(w.t.ctx, { roundDraft: draft(w, { audience: few }) });
    expect(preview).toMatchObject({ totalOnly: true, dimensions: [], coverage: { reachable: 6 } });
    const plantOnly = { groups: [[{ kind: 'unit', values: [QUALITY], descendants: true }]], persons: [], exclusions: { groups: [], persons: [] } };
    expect((await previewAudience(w.t.ctx, { roundDraft: draft(w, { audience: plantOnly }) })).refusal).toEqual({ rule: 'audience_too_small', roundId: null });
    const scheduled = await scheduleRound(w.t.ctx, { ...draft(w, { audience: plantOnly }), ...window(w) });
    await expect(openRound(w.t.ctx, { roundId: scheduled.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'audience_too_small' } });
  });

  it('skips a pulse invitation for those who already had three in 30 days, and never a climate one', async () => {
    const w = await world();
    for (let n = 0; n < 3; n += 1) await openedRound(w, { dimensions: [] });
    const series = await saveSeries(w.t.ctx, { surveyId: w.pulse.id, cadenceDays: 30 });
    const pulse = await previewAudience(w.t.ctx, { roundDraft: draft(w, { surveyId: w.pulse.id, seriesId: series.id, dimensions: [] }) });
    expect(pulse.notReachable).toEqual({ noUser: 3, fatigue: 27 });
    expect(pulse.refusal?.rule).toBe('audience_too_small');
    const climate = await previewAudience(w.t.ctx, { roundDraft: draft(w, { dimensions: [] }) });
    expect(climate.notReachable.fatigue).toBe(0);
  });
});

describe('scheduling, opening, closing and cancelling', () => {
  it('schedules a Round, then opens it with the Audience version and the cohort stored, and admits only the reachable', async () => {
    const w = await world();
    const scheduled = await expectAuditEvent(w.t, { action: 'climate.round.scheduled' }, () => scheduleRound(w.t.ctx, { ...draft(w), ...window(w) }));
    expect(scheduled.state).toBe('scheduled');
    const opened = await expectAuditEvent(w.t, { action: 'climate.round.opened' }, () => openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version }));
    expect(opened.state).toBe('open');
    const [row] = await w.t.db.select().from(climateRound).where(eq(climateRound.id, scheduled.id));
    expect(row).toMatchObject({ state: 'open', minimum: 5, inScope: 30, reachable: 27, totalOnly: false });
    expect(row!.audienceVersionId).toBeTruthy();
    expect(row!.collectionId).toBeTruthy();
    const cohort = await w.t.db.select().from(climateRoundAudience).where(eq(climateRoundAudience.roundId, scheduled.id));
    expect(cohort).toHaveLength(30);
    expect(cohort.filter(member => member.channel === 'user')).toHaveLength(27);
    expect(cohort.filter(member => member.reason === 'no_user').map(member => member.personId).sort()).toEqual(w.withoutUser.map(member => member.personId).sort());
    // The cohort stores who and how. The optional sharing assignment is absent by default.
    expect(Object.keys(cohort[0]!).sort()).toEqual(['admissionId', 'channel', 'createdAt', 'id', 'invitedAt', 'organizationId', 'personId', 'reason', 'relationshipId', 'roundId', 'sharedReportingGroupId']);
    expect(cohort.every(member => member.sharedReportingGroupId === null)).toBe(true);
    expect(await w.t.db.select().from(climateReportingGroup).where(eq(climateReportingGroup.roundId, scheduled.id))).toHaveLength(3);

    const [invitation] = await myInvitations(w.production[0]!.user!.ctx, {});
    expect(invitation).toMatchObject({ roundId: scheduled.id, identityMode: 'anonymous', minimum: 5, minutes: 10 });
    await expect(admissionStatus(w.t.ctx, { admissionId: invitation!.admissionId })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });

  it('refuses an identified Round of a climate survey, a dimension it does not know and a close before its time', async () => {
    const w = await world();
    await expect(scheduleRound(w.t.ctx, { ...draft(w, { identityMode: 'identified', dimensions: [] }), ...window(w) })).rejects.toMatchObject({ details: { rule: 'identified_custom_only' } });
    await expect(scheduleRound(w.t.ctx, { ...draft(w, { dimensions: ['sex'] }), ...window(w) })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'dimension_unknown' } });
    await expect(scheduleRound(w.t.ctx, { ...draft(w), ...window(w), shareOn: '2026-01-01' as never })).rejects.toMatchObject({ details: { rule: 'share_after_close' } });
    const opened = await openedRound(w);
    await expect(closeRound(w.t.ctx, { roundId: opened.id })).rejects.toMatchObject({ details: { rule: 'round_not_due' } });
  });

  it('locks the identity mode once scheduled, and cancels only before opening', async () => {
    const w = await world();
    const scheduled = await scheduleRound(w.t.ctx, { ...draft(w), ...window(w) });
    await expect(scheduleRound(w.t.ctx, { roundId: scheduled.id, ...draft(w, { identityMode: 'identified', dimensions: [] }), ...window(w) })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await expect(scheduleRound(w.t.ctx, { roundId: scheduled.id, ...draft(w), ...window(w) }, { expectedVersion: scheduled.version + 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    const cancelled = await expectAuditEvent(w.t, { action: 'climate.round.cancelled' }, () => cancelRound(w.t.ctx, { roundId: scheduled.id }));
    expect(cancelled.state).toBe('cancelled');
    const opened = await openedRound(w);
    await expect(cancelRound(w.t.ctx, { roundId: opened.id })).rejects.toMatchObject({ details: { rule: 'round_cancel_before_opening' } });
    expect((await surveyRounds(w.t.ctx, { surveyId: w.annual.id })).map(round => round.state).sort()).toEqual(['cancelled', 'open']);
  });

  it('closes at its time with one Release from the frozen plan, deletes the sealed buffer, and refuses a second Release', async () => {
    const w = await world();
    const opened = await openedRound(w);
    await answerAs([...w.production, ...w.maintenance, ...w.quality, ...w.plant, ...w.sales], n => scale(1 + (n % 5)));
    expect((await w.t.db.select().from(questionnaireBuffer)).length).toBe(27);
    w.clock.advance(days(15));
    const closed = await expectAuditEvent(w.t, { action: 'climate.round.closed' }, () => closeRound(w.t.ctx, { roundId: opened.id }));
    expect(closed.state).toBe('released');
    expect(await w.t.db.select().from(questionnaireBuffer)).toEqual([]);
    await expect(closeRound(w.t.ctx, { roundId: opened.id })).rejects.toMatchObject({ details: { rule: 'round_not_open' } });

    const progress = await roundProgress(w.t.ctx, { roundId: opened.id });
    expect(progress).toMatchObject({ state: 'released', answered: { exact: 27 }, participation: 100, coverage: { inScope: 30, reachable: 27 }, notReachable: { noUser: 3, fatigue: 0 } });
    expect(progress.groups).toHaveLength(3);

    const [row] = await w.t.db.select().from(climateRound).where(eq(climateRound.id, opened.id));
    const hierarchy = await readRelease(w.t.ctx, { collectionId: row!.collectionId!, view: 'hierarchy' });
    // Anonymity: every shown cell reached its minimum; nothing names a person.
    for (const cell of hierarchy.cells) {
      if (cell.decision !== 'shown') continue;
      const answered = cell.answered && 'exact' in cell.answered ? cell.answered.exact : cell.answered && 'from' in cell.answered ? cell.answered.from : 0;
      expect(answered).toBeGreaterThanOrEqual(cell.minimum);
    }
    const everything = JSON.stringify({ progress, hierarchy });
    for (const member of [...w.production, ...w.sales]) expect(everything).not.toContain(member.personId);

    await grantFor(w.t, w.t, { capabilities: ['huvela.climate.manage', 'huvela.climate_results.read'] });
    expect((await catalogue(w.t.ctx, {})).releasedCells.filter(({ owner }) => owner === 'climate').map(({ code }) => code)).toEqual(['climate.round_results']);
    const board = { code: 'climate.insights', on: Instant.inZone(w.clock.now(), TimeZone.utc).date };
    const tile = (await evaluateBoard(w.t.ctx, board)).tiles[0];
    if (tile?.kind !== 'released') throw new Error(JSON.stringify(tile));
    expect(tile.cells.cells).toContainEqual(expect.objectContaining({
      key: expect.stringContaining(opened.id), coordinates: expect.objectContaining({ reporting_group: null, measure: 'coverage' }),
      state: 'value', value: 90,
    }));
    expect(tile.cells.cells).toContainEqual(expect.objectContaining({
      coordinates: expect.objectContaining({ reporting_group: expect.any(String), measure: 'coverage' }), state: 'value', value: expect.any(Number),
    }));
    const scoped = await evaluateBoard(w.t.ctx, { ...board, scope: { kind: 'unit', id: PLANT } });
    expect(scoped.tiles[0]).toMatchObject({ kind: 'error', error: { code: 'unsupported' } });
  });

  it('releases nothing when fewer than the minimum answered: insufficient', async () => {
    const w = await world();
    const opened = await openedRound(w, { dimensions: [] });
    await answerAs(w.production.slice(0, 3), () => scale(4));
    w.clock.advance(days(15));
    expect((await closeRound(w.t.ctx, { roundId: opened.id })).state).toBe('insufficient');
    expect((await roundProgress(w.t.ctx, { roundId: opened.id })).answered).toBeNull();
  });
});

describe('the guards across Rounds', () => {
  it('refuses a Round whose audience differs from a recent one by fewer than N people', async () => {
    const w = await world();
    await openedRound(w, { dimensions: [] });
    const carveOut = { ...EVERYONE, exclusions: { groups: [], persons: [w.sales[0]!.personId, w.sales[1]!.personId] } };
    const preview = await previewAudience(w.t.ctx, { roundDraft: draft(w, { audience: carveOut, dimensions: [] }) });
    expect(preview.refusal?.rule).toBe('differs_from_round');
    const scheduled = await scheduleRound(w.t.ctx, { ...draft(w, { audience: carveOut, dimensions: [] }), ...window(w) });
    await expect(openRound(w.t.ctx, { roundId: scheduled.id })).rejects.toMatchObject({ details: { rule: 'differs_from_round' } });
    // The same audience again is ordinary repetition.
    expect((await previewAudience(w.t.ctx, { roundDraft: draft(w, { dimensions: [] }) })).refusal).toBeNull();
  });
});

describe('Series', () => {
  it('saves a pulse Series of at least 14 days, pauses it, and refuses a Round of a paused Series', async () => {
    const w = await world();
    await expect(saveSeries(w.t.ctx, { surveyId: w.pulse.id, cadenceDays: 7 })).rejects.toMatchObject({ details: { rule: 'cadence_days' } });
    const series = await expectAuditEvent(w.t, { action: 'climate.series.created' }, () => saveSeries(w.t.ctx, { surveyId: w.pulse.id, cadenceDays: 30 }));
    const frequent = await previewAudience(w.t.ctx, { roundDraft: draft(w, { surveyId: w.pulse.id, seriesId: series.id }) });
    expect(frequent.reportingGroupMinimum).toBe(10);
    const paused = await expectAuditEvent(w.t, { action: 'climate.series.paused' }, () => pauseSeries(w.t.ctx, { seriesId: series.id }, { expectedVersion: series.version }));
    await expect(scheduleRound(w.t.ctx, { ...draft(w, { surveyId: w.pulse.id, seriesId: series.id }), ...window(w) })).rejects.toMatchObject({ details: { rule: 'series_paused' } });
    const resumed = await saveSeries(w.t.ctx, { seriesId: series.id, surveyId: w.pulse.id, cadenceDays: 91 }, { expectedVersion: paused.version });
    expect(resumed).toMatchObject({ state: 'active', cadenceDays: 91 });
  });
});

describe('reading Rounds', () => {
  it('needs huvela.climate.view for the preview and the progress, and gives a person only their own invitations', async () => {
    const w = await world();
    const opened = await openedRound(w);
    const reader = await w.t.asUser({ id: 'climate-hr' }, { permissions: [VIEW] });
    await expect(roundProgress(reader.ctx, { roundId: opened.id })).resolves.toMatchObject({ state: 'open', answered: null });
    await expect(roundProgress(w.production[0]!.user!.ctx, { roundId: opened.id })).rejects.toMatchObject({ code: 'no_permission' });
    expect(await myInvitations(w.sales[0]!.user!.ctx, {})).toHaveLength(1);
    expect(await myInvitations(reader.ctx, {})).toEqual([]);
    const [mine] = await myInvitations(w.sales[0]!.user!.ctx, {});
    await submitAnswers(w.sales[0]!.user!.ctx, { admissionId: mine!.admissionId, answers: scale(3) as never });
    expect(await myInvitations(w.sales[0]!.user!.ctx, {})).toEqual([]);
    const audience = await w.t.db.select().from(climateRoundAudience)
      .where(and(eq(climateRoundAudience.roundId, opened.id), eq(climateRoundAudience.personId, w.sales[0]!.personId as Id)));
    // Answering changes nothing the area keeps about the person.
    expect(audience[0]).toMatchObject({ channel: 'user', reason: null });
  });
});
