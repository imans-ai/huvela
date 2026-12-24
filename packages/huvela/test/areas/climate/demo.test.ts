/**
 * The `surveys` and `rounds` share of the demo story: the annual climate survey and the Manaus
 * plant's pulse, designed in the past; the annual Round two quarters ago and the pulse's Round last
 * quarter, answered as the cast and released through the entry point; the pulse's current Round
 * collecting, with the employee persona's invitation unanswered. Loaded with the cast people port.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { actionPlans, commentsToReview, myInvitations, myPlans, releasedComments, roundProgress, roundResults, seriesTrend } from '../../../server/areas/climate';
import { climateJourneyWindow } from '../../../server/areas/climate/journeys/schema';
import { climateRound } from '../../../server/areas/climate/rounds/schema';
import { climateSurvey } from '../../../server/areas/climate/surveys/schema';
import { register as registerJourneys } from '../../../server/composition/climate/journeys';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { readRelease } from '../../../server/kernel/questionnaire';
import { questionnaireBuffer } from '../../../server/kernel/questionnaire/schema';
import { registerDemoDefaults } from '../../support/demo';
import { Instant } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

function contextOf(t: TestContext, user: TestContext) {
  const host = { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

describe('the demo', () => {
  beforeAll(registerDemoDefaults);
  it('seeds past shared results, a pulse trend and a Drop Signal, and one Round collecting now', async () => {
    registerJourneys();
    const t = await createTestContext({ permissions: 'all' });
    const wanted = new Set<string>(['climate']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const ctx = contextOf(t, t);
    const loaded = await loadDemo(ctx, { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');

    const journeyIds = new Set((await t.db.select().from(climateJourneyWindow)).map(row => row.roundId));
    const allRounds = (await t.db.select().from(climateRound)).filter(row => row.organizationId === t.organization.id)
      .sort((a, b) => Instant.compare(a.opensAt, b.opensAt));
    const journeyRounds = allRounds.filter(row => journeyIds.has(row.id));
    expect(journeyRounds.map(row => row.state)).toEqual(['released', 'released', 'insufficient']);
    const boxRounds = allRounds.filter(row => row.suggestionMonth !== null);
    expect(boxRounds.map(row => row.state)).toEqual(['released', 'insufficient', 'open']);
    const mood = (await t.db.select().from(climateSurvey)).find(row => row.template === 'mood' && row.organizationId === t.organization.id)!;
    expect(allRounds.find(row => row.surveyId === mood.id)).toMatchObject({ state: 'released', identityMode: 'anonymous', seriesId: expect.any(String) });
    const rounds = allRounds.filter(row => !journeyIds.has(row.id) && row.suggestionMonth === null && row.surveyId !== mood.id);
    expect(rounds.map(row => row.state)).toEqual(['released', 'released', 'released', 'open']);
    for (const row of rounds) expect(Instant.isBefore(row.opensAt, t.clock.now())).toBe(true);

    const [annual, pulse, secondPulse, current] = rounds;
    const annualProgress = await roundProgress(ctx, { roundId: annual!.id });
    expect(annualProgress.coverage?.representative).toBe(true);
    expect(annualProgress.notReachable?.noUser).toBeGreaterThan(0);
    const byUnit = await readRelease(ctx, { collectionId: annual!.collectionId!, view: 'by_unit_top' });
    expect(byUnit.viewOutcome).toBe('released');
    expect(byUnit.cells.filter(cell => cell.decision === 'shown').length).toBeGreaterThanOrEqual(3);

    const pulseProgress = await roundProgress(ctx, { roundId: pulse!.id });
    expect(pulseProgress.groups.map(group => group.residual).sort()).toEqual([false, true]);
    const hierarchy = await readRelease(ctx, { collectionId: pulse!.collectionId!, view: 'hierarchy' });
    expect(hierarchy.viewOutcome).toBe('released');
    expect(hierarchy.cells.some(cell => cell.decision === 'shown' && cell.group.reporting_group !== null)).toBe(true);

    const listeningOwner = contextOf(t, await t.asUser({ id: 'demo-persona:hr_generalist' }, {
      permissions: ['huvela.climate.manage', 'huvela.climate_results.read', 'huvela.climate_comments.review', 'huvela.climate_plans.manage'],
    }));
    expect((await roundResults(listeningOwner, { roundId: annual!.id })).sharing.stage).toBe('everyone');
    const queue = await commentsToReview(listeningOwner, { roundId: annual!.id });
    expect(queue.items).toHaveLength(20);
    expect(queue.items.filter(item => item.status === 'redacted')).toHaveLength(3);
    const suggestions = await commentsToReview(listeningOwner, { roundId: boxRounds[0]!.id });
    expect(suggestions.items).toHaveLength(12);
    expect(suggestions.topics).toContainEqual({ value: 'processes', percent: 50 });
    expect((await releasedComments(listeningOwner, { roundId: annual!.id })).items).toHaveLength(15);
    const results = await roundResults(listeningOwner, { roundId: secondPulse!.id });
    expect(results.sharing).toMatchObject({ stage: 'managers', late: true });
    expect(results.signals.length).toBeGreaterThan(0);
    const insufficient = await roundResults(listeningOwner, { roundId: journeyRounds[2]!.id });
    expect(insufficient).toMatchObject({ outcome: 'insufficient', coverage: { inScope: 2 }, items: [], signals: [] });
    const trend = await seriesTrend(listeningOwner, { seriesId: pulse!.seriesId! });
    expect(trend.rounds.map(round => round.roundId)).toEqual([pulse!.id, secondPulse!.id]);

    // The current Round still collects: its answers are sealed, and the employee persona has not answered.
    expect((await t.db.select().from(questionnaireBuffer)).filter(row => row.collectionId === current!.collectionId).length).toBeGreaterThan(0);
    const employee = contextOf(t, await t.asUser({ id: 'demo-persona:employee', name: 'Josué' }, { permissions: ['huvela.self.use'] }));
    expect((await actionPlans(listeningOwner, { status: 'closed' })).items.map(row => row.state).sort()).toEqual(['completed', 'not_pursued']);
    expect((await myPlans(employee, {})).find(row => row.state === 'not_pursued')?.reason).toBeTruthy();
    const invitations = await myInvitations(employee, {});
    expect(invitations.map(invitation => invitation.roundId)).toEqual([current!.id]);
  }, 600_000);
});
