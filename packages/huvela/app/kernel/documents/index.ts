/**
 * Client entry point of the `documents` kernel module. Never imports `server/` (ADR 0010); the
 * response types in `./forms` mirror the routes under `/api/huvela/ui/documents/`.
 *
 * - Reads: `useMyDocuments`, `useDocument`, `useDocumentsOf`.
 * - Changes: `useFulfilRequest`, `useStoreVersion`, `useSubmitOwnDocument` (a person's own upload); `useOpenVersion` opens a version through a
 *   short-lived read link.
 * - Components: `DocumentList` (the Documents of a subject, for other areas to embed),
 *   `DocumentViewer` (one Document and its versions), `DocumentUploadForm` (the upload slideover).
 * - Acceptance: `useMyAcceptances`, `useAcceptanceToShow`, `useAccept` and `AcceptanceDialog` (the
 *   exact text, the statement and the confirmation); policies (`usePolicies`, `usePolicyStatus`,
 *   `PolicyForm`) and templates (`useTemplates`, `useTemplate`, `TemplateForm`) for Settings.
 * - Ceremonies and Required Signers: `ceremonyCandidates`, `useAcceptanceBundleToShow`,
 *   `useAcceptBundle` and `AcceptanceCeremonyDialog` (several texts, each with its statement, one
 *   confirmation); `useSignerStates` and `signerStateColor` for a version's signers.
 * - The Inbox: its Acceptances are drawn in the reading pane by `InboxAcceptancePane`.
 * - Reading mode: `AcceptanceReader` (one text at full width with a sticky bar whose button names
 *   the level, a yes/no with the exact statement, then `AcceptanceReceipt` under the text),
 *   `AcceptanceBundleReader` (stacked cards, each opening its full text, one confirmation for all)
 *   and `PolicyFollowUp` (one `SegmentedBar` per published version that filters the names below,
 *   within the reader's access). Helpers: `readingTarget`, `requestById`, `requestForDocument`,
 *   `followUpRows`, `followUpLabelKey`, `followUpStateOf`.
 */
import { inboxRenderers } from '../inbox';
import InboxAcceptancePane from './InboxAcceptancePane.vue';

export { useDocument, useDocumentsOf, useFulfilRequest, useMyDocuments, useOpenVersion, useStoreVersion, useSubmitOwnDocument } from './queries';
export type { DocumentsSubject, UploadBody } from './queries';
export {
  ACCEPTED_FILES, MAX_FILE_BYTES, OWN_UPLOAD_TYPES, documentName, expiryColor, fileProblem, requestColor, toBase64, typeKey, typeLabel, versionColor,
} from './forms';
export type {
  DocumentDetail, DocumentState, DocumentView, ExpiryStatus, MyDocuments, ReadLink, RequestState, RequestView, VersionState, VersionView,
} from './forms';
export { default as DocumentList } from './DocumentList.vue';
export { default as DocumentUploadForm } from './DocumentUploadForm.vue';
export { default as DocumentViewer } from './DocumentViewer.vue';
export {
  ACCEPTANCE_LEVELS, FOLLOW_UP_LOOK, FOLLOW_UP_STATES, acceptanceStateColor, acceptedShare, ceremonyCandidates, fieldPlaceholder, followUpLabelKey,
  followUpRows, followUpStateOf, memberStateColor, readingTarget, requestById, requestForDocument, signerStateColor, statementLocaleOf,
} from './acceptance';
export type {
  AcceptanceContent, AcceptanceLevel, AcceptanceRequestState, AcceptanceRequestView, AcceptanceSummary, AcceptanceToShow, AudienceRef,
  AuthenticationMethod, BundleResult, BundleToShow, FollowUpPerson, FollowUpState, MemberState, MergeFieldView, MyAcceptances, PersonMatch,
  PolicyMemberSource, PolicyMemberStatus, PolicyStatus, PolicyVersionFollowUp, PolicyView, SignatureMeans, SignerState, SignerStates, SignerView,
  TemplateDetail, TemplateVersionView, TemplateView,
} from './acceptance';
export {
  useAccept, useAcceptBundle, useAcceptanceBundleToShow, useAcceptanceToShow, useAddPolicyMembers, useCreatePolicy, useCreateTemplate,
  useMemberCandidates, useMergeFields, useMyAcceptances, usePolicies, usePolicyStatus, usePublishPolicy, usePublishTemplate, useSignerStates,
  useTemplate, useTemplates,
} from './acceptance-queries';
export type { AcceptBody, CeremonyBody, PolicyBody, PolicyMemberBody, PolicyMembersBody, TemplateBody } from './acceptance-queries';
export { default as AcceptanceBundleReader } from './AcceptanceBundleReader.vue';
export { default as AcceptanceCeremonyDialog } from './AcceptanceCeremonyDialog.vue';
export { default as AcceptanceDialog } from './AcceptanceDialog.vue';
export { default as AcceptanceReader } from './AcceptanceReader.vue';
export { default as AcceptanceReceipt } from './AcceptanceReceipt.vue';
export { default as PolicyFollowUp } from './PolicyFollowUp.vue';
export { default as PolicyForm } from './PolicyForm.vue';
export { default as TemplateForm } from './TemplateForm.vue';

inboxRenderers.register({ source: 'documents.pending_acceptances', pane: InboxAcceptancePane });
