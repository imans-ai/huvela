/**
 * Client entry point of the `recognition` area: the wall's card, the give dialog, the report form,
 * the Celebrations list and Home card, the settings section and the composables of its routes.
 * Never imports `server/` (ADR 0010).
 *
 * For the intranet: `RecognitionCard` with `:actions="false"` is the feed card of a Recognition
 * Feed Entry; `CelebrationList` shows Celebrations.
 */
import { defineHomeCard } from '../../kernel/screens';
import CelebrationsCard from './CelebrationsCard.vue';

/** The area's Home cards, the same ids as the server's (`server/composition/recognition.ts`). */
export const homeCards = [defineHomeCard({ id: 'recognition.celebrations', component: CelebrationsCard })];

export {
  useCelebrations, useMine, useModerationQueue, useRecognise, useRecognitionCommands, useRecognitionSettings, useSaveSettings, useSetPreference, useWall,
} from './queries';
export { appendCards, cardActions, dayAndMonth, labelIn, namesOf, personName, valueName, weekAround } from './labels';
export { ANNIVERSARY_DISPLAYS, CELEBRATION_SCOPES, MAX_RECIPIENTS, MESSAGE_MAX, MESSAGE_MIN, PREFERENCES, REPORT_REASONS } from './types';
export type {
  AnniversaryDisplay, Celebration, CelebrationKind, CelebrationScope, CelebrationsView, CompanyValue, MinePage, ModerationQueue, PartState, PersonRef,
  Preference, Publication, RecognitionCard as RecognitionCardView, RecognitionSettings, RecognitionSettingsView, ReportReason, ReportedItem, Role,
  WallPage,
} from './types';
export { default as RecognitionCard } from './RecognitionCard.vue';
export { default as GiveRecognitionSlideover } from './GiveRecognitionSlideover.vue';
export { default as ReportSlideover } from './ReportSlideover.vue';
export { default as CelebrationList } from './CelebrationList.vue';
export { default as RecognitionSettingsSection } from './RecognitionSettingsSection.vue';
