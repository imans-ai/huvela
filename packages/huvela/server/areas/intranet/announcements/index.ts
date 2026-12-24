/**
 * Operation group `announcements` of the `intranet` area, server side: the Read Confirmation and
 * the Follow-up List (ADR 0142, ADR 0145),
 * re-exported by the area's entry point.
 *
 * - Commands: `openAnnouncement` (the only open: the full view, after the notice),
 *   `confirmReading`, `recordAttestation`, `disputeAttestation`, `withdrawAttestation`,
 *   `remindPending`, `sendSafetyAlert`, `setFollowUpDetail`.
 * - At an enrolled kiosk (the device principal of `intranet.read_confirmation`):
 *   `kioskConfirmations(ctx, { code, pin, locale? })` lists what the worker it identifies still has
 *   to confirm, and `confirmReading` with `worker: { code, pin }` confirms with the method `kiosk`.
 * - Reads: `myConfirmations`, `confirmations` (the publishing team's Follow-up List),
 *   `teamConfirmations` (the line manager's, current direct reports only), `readership`,
 *   `printableNotice`, `followUpSettings`.
 * - What an announcement asks (a Read Confirmation, the common-area flag, a linked Policy
 *   Document) is chosen in `saveAnnouncement` through `nextAsks` / `writeAsks`, and the
 *   Publications group calls `onRelease` / `onWithdrawn` / `confirmationBlock`.
 *
 * Hidden: one request per addressed Person and material version with the due date in the reader's
 * business days, late entrants until `enrol_until`, leavers closed as not applicable, the pause
 * while away and for two business days after, two automatic reminders and one manual one; the
 * notice stamped on each request; the state derivation with its qualifiers, the switch over the
 * Organization, every Legal Entity and the pack, and the floor of ten; the Acceptance read live;
 * the access log of every opening; first opens kept as dates for 90 days after expiry; readership
 * counters and frozen, suppressed checkpoints. A Read Confirmation is not an Acceptance, not
 * Evidence and never a consent. No export, print or outbox event exists for the list.
 */
export { openAnnouncement, confirmReading } from './reading';
export type { ConfirmReadingInput, ConfirmReadingResult, OpenAnnouncementInput, OpenedAnnouncement } from './reading';
export { READ_CONFIRMATION_CAPABILITY, kioskConfirmations } from './kiosk';
export type { KioskAnnouncement, KioskConfirmations, KioskConfirmationsInput, KioskWorker } from './kiosk';
export { disputeAttestation, recordAttestation, withdrawAttestation } from './attestations';
export type { RecordAttestationInput } from './attestations';
export { confirmations, printableNotice, readership, remindPending, sendSafetyAlert, teamConfirmations } from './followup';
export { readershipCheckpoints } from './checkpoints';
export type { FollowUpPerson, FollowUpView, PrintableNotice, ReadershipView, TeamAnnouncement, TeamConfirmationsView } from './followup';
export { CONFIRMATION_CARD_ITEMS, confirmationCard, myConfirmations } from './mine';
export type { CardConfirmation, ConfirmationCardLine, MyAttestationItem, MyConfirmationItem, MyConfirmationsView, ReaderConfirmation } from './mine';
export { followUpSettings, setFollowUpDetail } from './settings';
export type { AnnouncementAsks, AsksInput, FollowUpSettingsView, ReadConfirmationInput, SetFollowUpDetailInput } from './settings';
export { registerAnnouncements } from './registration';
export { onPersonChanged } from './requests';
export {
  ATTESTATION_STATES, CONFIRMATION_METHODS, DETAIL_MINIMUM, ENROLMENTS, FOLLOW_UP_QUALIFIERS, FOLLOW_UP_STATES, REQUEST_STATES,
} from './domain/followup';
export type { AttestationState, Enrolment, FollowUpQualifier, FollowUpState, RequestState } from './domain/followup';
export * as announcementsInputs from './inputs';
