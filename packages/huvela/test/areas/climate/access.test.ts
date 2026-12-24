/**
 * Who reads what of the `climate` area's Surveys and Rounds, as data. Surveys, Series and Rounds
 * are Organization records read under Host Permissions only (`huvela.climate.view`, `.manage`);
 * their reads name nobody. The one read about a Person is `myInvitations`, the viewer's own,
 * through the questionnaire kernel's viewer rule. Every operation of the entry point is listed
 * here, so that a new one is a decision about its read path.
 */
import { describe, expect, it } from 'vitest';
import * as entry from '../../../server/areas/climate';
import { comparisonRounds, myInvitations, previewAudience, roundProgress, scheduleRound, speakUpDoors, startSuggestionBox, submitSuggestion, surveyRounds } from '../../../server/areas/climate';
import { EVERYONE, world, window } from './world';

const OPERATIONS = Object.entries(entry)
  .filter(([, value]) => typeof value === 'function' && 'operation' in value)
  .map(([name, value]) => [name, (value as unknown as { kind: string }).kind] as const)
  .sort(([a], [b]) => a.localeCompare(b));

/**
 * The read path of each operation: a Host Permission, or the viewer's own. `results`: either
 * results Permission, each through the viewer's lens on the cells (`results.test.ts`).
 * `comment-review` requires the Host Permission, matching Grant, Round assignment and separation;
 * `whole-results` requires a results Grant covering the whole cohort at the current stage
 * (`comments.test.ts`). Action Plans have separate paths for scoped staff, owners, and respondents.
 */
const PATHS: Readonly<Record<string, 'huvela.climate.view' | 'huvela.climate.manage' | 'huvela.climate.configure' | 'huvela.climate_results.read' | 'huvela.climate_results.team' | 'huvela.climate_results.export' | 'results' | 'self' | 'comment-review' | 'whole-results' | 'plan-staff' | 'plan-visibility' | 'plan-manager' | 'plan-owner' | 'plan-respondent'>> = {
  actionPlans: 'plan-visibility',
  activatePlan: 'plan-manager',
  advanceSharing: 'huvela.climate.manage',
  archiveSurvey: 'huvela.climate.manage',
  bankItems: 'huvela.climate.view',
  cancelRound: 'huvela.climate.manage',
  closePlan: 'plan-manager',
  closeRound: 'huvela.climate.manage',
  commentReviewers: 'huvela.climate.manage',
  commentSeparation: 'huvela.climate.configure',
  commentsToReview: 'comment-review',
  comparisonRounds: 'huvela.climate.manage',
  exportResults: 'huvela.climate_results.export',
  forwardComment: 'comment-review',
  getPlan: 'plan-visibility',
  journeyReleaseLinks: 'huvela.climate.view',
  journeySeriesOfSurvey: 'huvela.climate.view',
  journeyTriggers: 'huvela.climate.view',
  myInvitations: 'self',
  myPlans: 'plan-respondent',
  mySharedResults: 'self',
  openRound: 'huvela.climate.manage',
  pauseSeries: 'huvela.climate.manage',
  planSources: 'plan-staff',
  previewAudience: 'huvela.climate.view',
  publishSurvey: 'huvela.climate.manage',
  recordOutcome: 'plan-owner',
  releasedComments: 'whole-results',
  releasedThemes: 'results',
  reviewComment: 'comment-review',
  roundResults: 'huvela.climate_results.read',
  roundProgress: 'huvela.climate.view',
  saveBankItem: 'huvela.climate.manage',
  saveJourneySeries: 'huvela.climate.manage',
  savePlan: 'plan-staff',
  saveSeries: 'huvela.climate.manage',
  saveSurveyDraft: 'huvela.climate.manage',
  scheduleRound: 'huvela.climate.manage',
  seriesTrend: 'results',
  setCommentReviewers: 'huvela.climate.manage',
  setCommentSeparation: 'huvela.climate.configure',
  speakUpDoors: 'self',
  startSuggestionBox: 'huvela.climate.manage',
  submitSuggestion: 'self',
  survey: 'huvela.climate.view',
  surveyRounds: 'huvela.climate.view',
  surveys: 'huvela.climate.view',
  surveySeries: 'huvela.climate.view',
  tagComment: 'comment-review',
  teamResults: 'huvela.climate_results.team',
  templates: 'huvela.climate.view',
};

describe('the read paths of Surveys and Rounds', () => {
  it('lists every operation of the entry point with its path', () => {
    // Journey occurrence recording is an internal cross-area port, not a Host operation.
    expect(OPERATIONS.map(([name]) => name).filter(name => name !== 'recordJourneyOccurrence')).toEqual(Object.keys(PATHS).sort((a, b) => a.localeCompare(b)));
  });

  it('refuses every read and command to someone without the Host Permission, and gives an invitation only to its Person', async () => {
    const w = await world();
    const scheduled = await scheduleRound(w.t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) });
    const employee = w.sales[0]!.user!;
    const limited = await w.t.asUser({ id: 'climate-no-self' }, { permissions: [] });
    await expect(speakUpDoors(limited.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(submitSuggestion(limited.ctx, { text: 'No access' })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(startSuggestionBox(employee.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(roundProgress(employee.ctx, { roundId: scheduled.id })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(surveyRounds(employee.ctx, { surveyId: w.annual.id })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(comparisonRounds(employee.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(previewAudience(employee.ctx, { roundDraft: { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [] } })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(scheduleRound(employee.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) })).rejects.toMatchObject({ code: 'no_permission' });
    // Before opening nobody is invited; the preview and the progress name nobody.
    expect(await myInvitations(employee.ctx, {})).toEqual([]);
    const preview = await previewAudience(w.t.ctx, { roundDraft: { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [] } });
    const progress = await roundProgress(w.t.ctx, { roundId: scheduled.id });
    for (const member of [...w.production, ...w.withoutUser, ...w.sales]) {
      expect(JSON.stringify({ preview, progress })).not.toContain(member.personId);
    }
  }, 120_000);
});
