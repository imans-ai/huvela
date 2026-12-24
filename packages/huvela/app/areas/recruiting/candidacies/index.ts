/**
 * Operation group `candidacies` of the `recruiting` area, client side, with the talent and messages
 * groups' screens it hosts: the pipeline of an Opening (`OpeningPipeline`, the board and its list
 * twin), the forms that add a candidate, move or close a Candidacy, edit the Talent Profile and
 * prepare a Message, put a Candidacy on hold (`HoldForm`) and act on many at once (`BulkForm`, the
 * pipeline's selection mode), the composables of their routes, and the Person Record tab "Selection
 * history", registered with the people area's frame. Re-exported by the area's client entry. Never
 * imports `server/`.
 */
import { registerRecordTab } from '../../people';
import SelectionHistoryTab from './SelectionHistoryTab.vue';

/** The id of the Person Record tab; the server rule registered under the same id lists it. */
export const SELECTION_HISTORY_TAB = 'candidacies.selection_history';

registerRecordTab({ id: SELECTION_HISTORY_TAB, labelKey: 'huvela.recruiting.candidacies.history.tab', order: 70, component: SelectionHistoryTab });

export {
  useBoard, useCandidaciesToReview, useCandidacy, useCandidacyCommands, useCandidacyList, useCandidateDuplicates, useMessageTemplates, useMyCandidacies,
  useNoteRetraction, usePersonHistory, useRecordSent, useTalentCommands, useTalentProfile, useBulkCandidacies,
} from './queries';
export type { BulkRequest } from './queries';
export { bulkItemsOf, clockState, columnsOf, dropTargets, mailtoOf, messagingOf, moveWarning, toggleAll, toggleSelected } from './pipeline';
export { BULK_ACTIONS, CANDIDACY_ORIGINS, LANGUAGE_LEVELS, MAX_BULK_ITEMS, MESSAGE_CHANNELS, MESSAGE_KINDS, WITHDRAWAL_MEANS } from './types';
export type {
  BoardView, BulkAction, BulkResult, CandidacyAction, CandidacyCard, CandidacyDetail, CandidacyFlags, CandidacyLine, CandidacyResult, CloseReasonChoice, FlagsResult,
  MessageView, NoteView, StageClock, TalentProfileView,
} from './types';
export { default as BulkForm } from './BulkForm.vue';
export { default as CandidacyProfile } from './CandidacyProfile.vue';
export { default as CandidateForm } from './CandidateForm.vue';
export { default as HoldForm } from './HoldForm.vue';
export { default as MessageComposer } from './MessageComposer.vue';
export { default as MoveForm } from './MoveForm.vue';
export { default as OpeningPipeline } from './OpeningPipeline.vue';
export { default as TalentProfileForm } from './TalentProfileForm.vue';
export { default as WithdrawalForm } from './WithdrawalForm.vue';
export { default as SelectionRecord } from './SelectionRecord.vue';
