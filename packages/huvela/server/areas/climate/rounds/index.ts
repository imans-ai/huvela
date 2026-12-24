/**
 * Operation group `rounds` of the `climate` area, server side (ADR 0130, ADR 0131 as amended by ADR
 * 0171), re-exported by the area's entry point.
 *
 * - Running: `previewAudience`, `scheduleRound`, `openRound`, `closeRound`, `cancelRound`;
 *   `saveSeries`, `pauseSeries`; reads `roundProgress`, `surveyRounds`, `surveySeries`.
 * - For me: `myInvitations` (answered on the questionnaire kernel's page).
 * - Events `climate.round.opened.v1` and `climate.round.released.v1 { roundId, outcome }`; due
 *   work `climate.openRound` and `climate.closeRound`.
 *
 * Hidden: the engine's `survey` Collection and its Admissions, sealed buffer and one Release; the
 * Audience version and cohort a Round stores; the choice of relationship; reachability and the
 * fatigue rule; the minimums of each Group Dimension; Reporting Group merging; the total-only rule;
 * the guards across Rounds; the Release Plan and its expected groups.
 */
export { cancelRound, closeRound, openRound, scheduleRound } from './rounds';
export type { RoundSaved, ScheduleRoundInput } from './rounds';
export { myInvitations, previewAudience, roundProgress, surveyRounds } from './reads';
export type { AudiencePreviewView, Invitation, ReportingGroupView, RoundDraftInput, RoundListItem, RoundView } from './reads';
export { MIN_CADENCE_DAYS, pauseSeries, saveSeries, surveySeries } from './series';
export type { SeriesView } from './series';
export { GROUP_DIMENSIONS, TENURE_BANDS } from './domain/rules';
export type { Coverage, ForecastPoint, GroupDimension } from './domain/rules';
export { CHANNELS, ROUND_IDENTITY_MODES, ROUND_STATES, SERIES_STATES } from './schema';
export type { RoundIdentityMode, RoundState, SeriesState } from './schema';
export { closeRoundWork, openRoundWork, roundOpened, roundReleased } from './kinds';
export { registerRounds } from './registration';
export { registerSpeakUpLink, speakUpDoors, startSuggestionBox, submitSuggestion } from './listening';
export type { SpeakUpDestination, SpeakUpDoor, SpeakUpLink } from './listening';
export { SUGGESTION_TOPICS } from './listening-content';
export * as roundsInputs from './inputs';
