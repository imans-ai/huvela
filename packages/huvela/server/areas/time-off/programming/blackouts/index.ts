/**
 * The Blackout Period part of operation group `programming`, re-exported by the group's entry.
 *
 * - Commands: `saveBlackoutPeriod`, `endBlackoutPeriod`. Read: `blackoutPeriods`.
 * - For the requests and programming groups: `blackoutCheck` (what the Blackout Periods say about
 *   some dates) and `assertNotBlocked` (refuses what a block refuses).
 *
 * Hidden: the scope read on the first day the dates and the Blackout Period share, the exceptions,
 * the categories and types, and the rule that a block never touches a protected type, HR
 * recording or employer programming.
 */
export { assertNotBlocked, blackoutCheck, blackoutPeriods, endBlackoutPeriod, saveBlackoutPeriod } from './blackouts';
export type { BlackoutAnswer, BlackoutCheckInput, BlackoutException, BlackoutInput, BlackoutMatch, BlackoutView } from './blackouts';
export { BLACKOUT_ORIGINS } from './domain/rules';
export type { BlackoutOrigin } from './domain/rules';
export { BLACKOUT_EFFECTS, BLACKOUT_SCOPES } from './schema';
export type { BlackoutEffect, BlackoutScope } from './schema';
export * as blackoutsInputs from './inputs';
