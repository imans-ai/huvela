import { describe, expect, it } from 'vitest';
import { journeyReleaseLinks, myInvitations, pauseSeries, publishSurvey, recordJourneyOccurrence, roundProgress, saveJourneySeries, saveSurveyDraft, surveyRounds } from '../../../server/areas/climate';
import { offboardingCommunicated } from '../../../server/areas/journeys';
import { movementApplied, relationshipCancelled, relationshipConfirmed } from '../../../server/areas/people';
import { absenceReturnRecorded } from '../../../server/areas/time-off';
import { register as registerJourneys } from '../../../server/composition/climate/journeys';
import { defineCommand } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { type EventData, type EventType, drainOutbox, publish } from '../../../server/kernel/outbox';
import { runDue } from '../../../server/kernel/scheduler';
import { expectAuditEvent, linkFor, recordTestAuditEvent, testSubjectKind } from '../../support';
import { type World, day, days, world } from './world';

registerJourneys();

async function setup(w: World, key: string, template: 'onboarding' | 'exit' = 'onboarding') {
  const draft = await saveSurveyDraft(w.t.ctx, { template });
  await publishSurvey(w.t.ctx, { surveyId: draft.id });
  await saveJourneySeries(w.t.ctx, { surveyId: draft.id, triggerKey: key });
  return draft.id;
}

const send = <D extends EventData>(w: World, type: EventType<D>, data: D) => defineCommand('test.sendJourneyEvent', async (ctx, _: Record<string, never>) => {
  await publish(ctx, type, { subject: { kind: testSubjectKind, id: newId() }, data });
  await recordTestAuditEvent(ctx);
})(w.t.ctx, {});

describe('journey Series', () => {
  it('admits once per window even when a confirmed hire or a milestone is replayed', async () => {
    const { t, clock, production } = await world();
    const draft = await saveSurveyDraft(t.ctx, { template: 'onboarding' });
    await publishSurvey(t.ctx, { surveyId: draft.id });
    await saveJourneySeries(t.ctx, { surveyId: draft.id, triggerKey: 'people.hired' });
    const hire = production[0]!;
    const input = { triggerKey: 'people.hired', occurrenceKey: hire.relationshipId, personId: hire.personId, relationshipId: hire.relationshipId, anchorDate: day('2026-10-01') };
    const first = await expectAuditEvent(t, { action: 'climate.journey_occurrence.recorded' }, () => recordJourneyOccurrence(t.ctx, input));
    expect(first).toHaveLength(3);
    expect(await recordJourneyOccurrence(t.ctx, input)).toEqual(first);
    expect(await myInvitations(hire.user!.ctx, {})).toHaveLength(0);
    await runDue(t.ctx);
    expect(await myInvitations(hire.user!.ctx, {})).toHaveLength(1);
    clock.advance(days(20));
    await expectAuditEvent(t, { action: 'climate.journey_occurrence.coalesced' }, () => runDue(t.ctx));
    expect(await surveyRounds(t.ctx, { surveyId: draft.id })).toHaveLength(1);
    expect(await myInvitations(hire.user!.ctx, {})).toHaveLength(1);
  });

  it('uses the owner events, rechecks sign-in and leaves an insufficient window without scores', async () => {
    const w = await world();
    const { t, clock, entity, withoutUser, production } = w;
    const surveyId = await setup(w, 'people.hired');
    const hire = withoutUser[0]!;
    const expired = withoutUser[1]!;
    const cancelled = production[0]!;
    for (const member of [hire, expired, cancelled]) {
      const { personId, relationshipId } = member;
      await send(w, relationshipConfirmed, { personId, relationshipId, legalEntityId: entity, kind: 'employee', startDate: day('2026-10-15') });
    }
    await send(w, relationshipCancelled, { personId: cancelled.personId, relationshipId: cancelled.relationshipId,
      legalEntityId: entity, startDate: day('2026-10-15'), wasConfirmed: true });
    await expectAuditEvent(t, { action: 'climate.journey_occurrence.ineligible' }, () => drainOutbox(t.ctx, { limit: 100 }));
    await expectAuditEvent(t, { action: 'climate.journey_occurrence.unreachable' }, () => runDue(t.ctx));
    const [window] = await surveyRounds(t.ctx, { surveyId });
    expect(window?.coverage).toMatchObject({ inScope: 2, reachable: 0 });
    const user = await t.asUser({ id: 'journey-new-user' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, user, hire.personId);
    await expectAuditEvent(t, { action: 'climate.journey_occurrence.admitted' }, () => drainOutbox(t.ctx));
    expect(await myInvitations(user.ctx, {})).toHaveLength(1);
    expect(await myInvitations(cancelled.user!.ctx, {})).toHaveLength(0);
    clock.advance(days(15));
    await expectAuditEvent(t, { action: 'climate.journey_occurrence.expired' }, () => runDue(t.ctx));
    clock.advance(days(34));
    await expectAuditEvent(t, { action: 'climate.journey_window.extended' }, () => runDue(t.ctx));
    expect((await roundProgress(t.ctx, { roundId: window!.id })).state).toBe('open');
    clock.advance(days(91));
    await runDue(t.ctx);
    expect(await roundProgress(t.ctx, { roundId: window!.id })).toMatchObject({ state: 'insufficient', coverage: { inScope: 2, reachable: 1 }, participation: null });
    expect(await journeyReleaseLinks(t.ctx, {})).toEqual([expect.objectContaining({ roundId: window!.id })]);
  }, 60_000);

  it('uses return, job change and exit producer payloads; fatigue skips journey but never exit', async () => {
    const w = await world();
    const member = w.production[0]!;
    const { personId, relationshipId, user } = member;
    const legalEntityId = w.entity;
    const returnedOn = day('2026-11-14');
    for (let n = 0; n < 3; n += 1) await setup(w, 'time-off.returned');
    const changed = await setup(w, 'people.job_changed');
    const exit = await setup(w, 'journeys.exit', 'exit');
    await send(w, absenceReturnRecorded, { absenceId: newId(), relationshipId, legalEntityId, touchedFrom: returnedOn, touchedTo: null, returnedOn });
    await drainOutbox(w.t.ctx, { limit: 100 });
    await runDue(w.t.ctx);
    expect(await myInvitations(user!.ctx, {})).toHaveLength(3);
    await send(w, movementApplied, { movementId: newId(), relationshipId, personId, legalEntityId, type: 'job_change', reasonClass: null,
      effectiveDate: day('2026-10-15'), factGroups: ['assignment'], correctsMovementId: null, batchId: null });
    await send(w, offboardingCommunicated, { caseId: newId(), relationshipId, personId, legalEntityId, modality: 'resignation',
      lastDayWorked: day('2026-11-13'), terminationDate: returnedOn });
    await drainOutbox(w.t.ctx);
    await expectAuditEvent(w.t, { action: 'climate.journey_occurrence.skipped_cap' }, () => runDue(w.t.ctx));
    expect((await surveyRounds(w.t.ctx, { surveyId: changed }))[0]?.coverage).toMatchObject({ inScope: 1, reachable: 0 });
    expect((await surveyRounds(w.t.ctx, { surveyId: exit }))[0]?.coverage).toMatchObject({ inScope: 1, reachable: 1 });
    expect(await myInvitations(user!.ctx, {})).toHaveLength(4);
    await expect(recordJourneyOccurrence(w.t.ctx, { triggerKey: 'missing.trigger', occurrenceKey: relationshipId,
      relationshipId, personId, anchorDate: returnedOn })).rejects.toMatchObject({ code: 'invalid_input' });
  }, 60_000);

  it('moves last-week milestones to the next quarter and checks versions on resume', async () => {
    const w = await world();
    const draft = await saveSurveyDraft(w.t.ctx, { template: 'onboarding' });
    await publishSurvey(w.t.ctx, { surveyId: draft.id });
    const input = { surveyId: draft.id, triggerKey: 'people.hired' };
    const series = await saveJourneySeries(w.t.ctx, input);
    const paused = await pauseSeries(w.t.ctx, { seriesId: series.id }, { expectedVersion: series.version });
    await expect(saveJourneySeries(w.t.ctx, { ...input, seriesId: series.id }, { expectedVersion: series.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await saveJourneySeries(w.t.ctx, { ...input, seriesId: series.id }, { expectedVersion: paused.version });
    const { personId, relationshipId, user } = w.production[0]!;
    await recordJourneyOccurrence(w.t.ctx, { triggerKey: input.triggerKey, occurrenceKey: relationshipId, personId, relationshipId, anchorDate: day('2026-11-28') });
    w.clock.advance(days(45));
    await runDue(w.t.ctx);
    expect(await myInvitations(user!.ctx, {})).toHaveLength(0);
    w.clock.advance(days(3));
    await runDue(w.t.ctx);
    expect(await myInvitations(user!.ctx, {})).toHaveLength(1);
    expect((await surveyRounds(w.t.ctx, { surveyId: draft.id }))[0]?.opensAt).toBe('2027-01-01T00:00:00.000Z');
  }, 60_000);
});
