/**
 * Server entry point of the `recognition` area (ADR 0132): Recognitions between colleagues for a
 * Company Value, with no points, no rankings and no rewards, their publication rule, the wall,
 * moderation and Celebrations (the only birthday and work-anniversary feature). It imports only
 * `people` and `org`.
 *
 * The module's only public surface (ADR 0010).
 *
 * - Commands: `recognise`, `withdraw`, `answerPublication`, `hideMine`, `report`, `moderate`,
 *   `setPreference`, `saveSettings`.
 * - Reads: `wall(ctx, { valueCode?, from?, to?, unitId?, establishmentId?, involvingMe?, cursor? })`,
 *   `mine`, `forFeed(ctx, { ids })`, `receivedBy(ctx, { personId, period })`,
 *   `celebrations(ctx, { from, to })`, `moderationQueue`, `settings` (with the Organization's
 *   monthly totals and the distribution by value, for settings holders only).
 * - Events (ids only): `recognition.recognition.published.v1`, `recognition.recognition.withdrawn.v1`.
 * - For the intranet: `celebrationEventSource`, the Event Source of its Events Calendar, and
 *   `recognitionFeedEntry`, a Feed Entry kind whose `render` is `forFeed`. The intranet's
 *   composition wires the Event Source and registers its own Feed Entry kind over `forFeed`.
 * - For the composition root: `registerRecognition`, `celebrationsThisWeek` (the Home card).
 *
 * Hidden: the allowance and same-person counters; the publication rule over several recipients'
 * preferences; the Visibility Restriction; recipients without a Host User; moderation states and
 * the 90-day disposal of a removed message; the Celebration audience and exclusions; reading the
 * Directory's opt-in instead of birth dates. Nothing here counts Recognitions per person.
 */
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { forFeed } from './reads';
import type { RecognitionCard } from './standing';

export { answerPublication, hideMine, recognise, withdraw } from './recognitions';
export type { AnswerInput, RecogniseInput } from './recognitions';
export { moderate, moderationQueue, report } from './moderation';
export type { HiddenItem, ModerateInput, ModerationQueue, ModerationResult, ReportInput, ReportedItem } from './moderation';
export { setPreference } from './preferences';
export type { SetPreferenceInput, StoredPreference } from './preferences';
export { saveSettings, settings } from './settings';
export type { CountryNote, MonthTotal, RecognitionSettings, RecognitionSettingsView, SaveSettingsInput, ValueTotal } from './settings';
export { WALL_PAGE_SIZE, forFeed, mine, receivedBy, wall } from './reads';
export type { MinePage, ReceivedByInput, WallInput, WallOptions, WallPage } from './reads';
export { celebrationEventSource, celebrations, celebrationsThisWeek } from './celebrations';
export type { Celebration, CelebrationEntry, CelebrationsView } from './celebrations';
export type { RecognitionCard } from './standing';
export type { PersonRef } from './people';
export { recognitionPublished, recognitionWithdrawn } from './signals';
export { recognitionKind } from './kinds';
export { registerRecognition } from './registration';
export { CELEBRATION_KINDS } from './domain/celebrations';
export type { CelebrationKind } from './domain/celebrations';
export { ANNIVERSARY_DISPLAYS, CELEBRATION_SCOPES, PART_STATES, PREFERENCES, REPORT_REASONS, REQUESTED_AUDIENCES } from './domain/model';
export type { AnniversaryDisplay, CelebrationScope, PartState, Preference, ReportReason, RequestedAudience } from './domain/model';
export type { Publication } from './domain/publication';
export * as recognitionInputs from './inputs';

/**
 * The Feed Entry kind of Recognitions for the intranet's feed (`registerFeedEntryKind`): one batch
 * per viewer, only what the viewer may see on the wall; a withdrawn one is dropped.
 */
export const recognitionFeedEntry = {
  kind: 'recognition.recognition',
  async render(ctx: OperationContext, refs: readonly Id[]): Promise<readonly RecognitionCard[]> {
    return (await forFeed(ctx, { ids: refs })).items;
  },
} as const;
