/**
 * Operation group `announcements` of the `intranet` area, client side: the notice before opening
 * (`ConfirmationNotice`), the reader's confirmation on the full view (`ConfirmationPanel`), the
 * Follow-up List with its bar (`FollowUpList`), "told in person" (`AttestationForm`), the Home card
 * "Needs your confirmation", and the reads and commands behind them. Re-exported by the area's
 * client entry. Never imports `server/`; `./types.ts` mirrors the routes.
 */
import { inboxRenderers } from '../../../kernel/inbox';
import { defineHomeCard } from '../../../kernel/screens';
import ConfirmationsCard from './ConfirmationsCard.vue';
import InboxConfirmationPane from './InboxConfirmationPane.vue';

inboxRenderers.register({ source: 'intranet.read_confirmations', pane: InboxConfirmationPane });

/** The Read Confirmation's Home card, the same id as the server's (`server/composition/intranet/announcements.ts`). */
export const confirmationHomeCards = [
  defineHomeCard({ id: 'intranet.needs-confirmation', component: ConfirmationsCard }),
];

export {
  useConfirmReading, useDisputeAttestation, useFollowUpSettings, useMyConfirmations, useOpenAnnouncement, usePrintableNotice, usePublisherFollowUp,
  useReadership, useRecordAttestation, useRemindPending, useSetFollowUpDetail, useTeamAnnouncements, useTeamFollowUp,
} from './queries';
export type { AttestationBody } from './queries';
export { SHOWN_LOOK, SHOWN_STATES, followUpNames, followUpSegments, isShownState, shownLabelKey, shownState } from './followup';
export type { ShownState } from './followup';
export { CHECKPOINTS, FOLLOW_UP_QUALIFIERS, FOLLOW_UP_STATES } from './types';
export type {
  AcceptanceState, AnnouncementAsks, AsksInput, AttestationState, CardConfirmation, Checkpoint, ConfirmationLine, Dimension, FollowUpPerson,
  FollowUpQualifier, FollowUpRow, FollowUpSettingsView, FollowUpState, FollowUpView, MyAttestationItem, MyConfirmationItem, MyConfirmationsView,
  PrintableNotice, ReaderConfirmation, ReadershipCounts, ReadershipView, RequestState, TeamAnnouncement, TeamConfirmationsView,
} from './types';
export { default as AttestationForm } from './AttestationForm.vue';
export { default as ConfirmationNotice } from './ConfirmationNotice.vue';
export { default as ConfirmationPanel } from './ConfirmationPanel.vue';
export { default as FollowUpList } from './FollowUpList.vue';
