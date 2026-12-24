/**
 * Server entry point of the `documents` kernel module: Documents, immutable versions, requests and
 * read links (ADR 0011); Acceptance, Document Templates and Policy Documents (ADR 0007, ADR 0011).
 *
 * The module's only public surface (ADR 0010). An area keeps a file about a subject and never
 * touches storage, hashes or access itself:
 *
 * - Commands: `storeDocument(ctx, { type, personId? | relationshipId?, legalEntityId?, subject?,
 *   dataClass, retentionRule?, expiresOn?, title?, file, issue? })`; `storeVersion` (after the first
 *   issue it supersedes the issued version and needs a `reason`); `issueVersion` and
 *   `rejectVersion` (review of a draft); `requestDocument(ctx, { type, relationshipId | personId,
 *   dataClass, due, anchor?, taskId? })`, `fulfilRequest`, `cancelRequest`. Each but the creating
 *   ones takes the version last read. A file is an upload (`{ name, content }`, base64) or bytes a
 *   server caller holds (`{ name, bytes }`, with `generated: 'text/html'` for Huvela's own output).
 * - Queries: `getDocument`, `documentsOf(ctx, { personId? | relationshipId? | subject? })`,
 *   `expiringDocuments(ctx, { withinDays?, legalEntityId? })`, `myDocuments` (the viewer's own
 *   Documents and waiting requests), `requestsOf`, `requestStatus` (for a Task waiting on a request).
 * - For a module that decides access for its own subject (the people area's requirements):
 *   `registerUploadGuard` (a rule every stored file passes, which may refuse its type and name its
 *   retention rule), `openRequestFor` and `submitForReview` (the request and upload paths without
 *   the caller's Permission), `documentFacts` and `requestFacts` (plain facts, no access
 *   projection).
 * - `readLink(ctx, { versionId, inline? })`: a short-lived link for a reader who may see the
 *   version; issuing it is the logged read.
 * - `eraseAttachedDocuments(ctx, { subjectKind, subjectIds })`: for the owner of a delegated
 *   subject kind, from its erase handler only (refused outside a disposal), the Documents attached
 *   to some of its records, deleted whole with their files (time off's certificate files).
 * - `registerSubjectAuthorizer(subjectKind, check)`, from the composition file of the module that
 *   owns the kind: `check(ctx, { subjectId, action })` → `allowed | denied`
 *   decides every read, list and read link of a Document attached to such a record, instead of the
 *   Document's class, so an attachment inherits the restrictions of its record. Kinds without one
 *   are read by class as before.
 * - Declared to others: the document-type Catalog Kind (`documentType`), the subject kinds
 *   `document` and `document_request`, the Notification type `documents.requested`, and Document as
 *   the Extensible Entity `documents.document`.
 *
 * Hidden: storage keys (`huvela/<organization>/<document>/<version>`) and the Host's storage seam;
 * the media type read from the content, the size limit and safe names; the content hash and its
 * Evidence Chain entry; the database trigger that keeps every version that is no longer a draft
 * immutable; the access check by each Document's own Data Class and its access-log entry; the read
 * link's lifetime and attachment disposition; one authorizer check per distinct record of a
 * listing, and a read link issued only after the check; the due date from the calendar; expiry and overdue
 * computed at read time; restricted records left out of lists (privacy). Never exposed: a storage key
 * or a permanent address, a change to an issued version, deletion outside the disposal path.
 * No malware scan exists: the Host offers none (`storage.ts` says where it goes).
 *
 * Acceptance:
 *
 * - `requestAcceptance(ctx, { documentId, personId, relationshipId?, level?, agreedValue?, subject? })`
 *   under `huvela.documents.manage`; `withdrawAcceptanceRequest`. A level only a Signature Provider
 *   collects, with none registered, is a typed `unsupported` and records nothing.
 * - `acceptDocument(ctx, { requestId, contentHash, locale?, confirmed })`: the viewer accepts what was
 *   asked of them. No input names a Person: only the Person asked, signed in, can accept.
 * - Reads: `myAcceptances`, `pendingAcceptances` / `pendingAcceptanceCount` (the Inbox's source),
 *   `acceptanceToShow` (the text, statement and hash the dialog shows), `acceptanceStatus` (for a
 *   Task or an approval waiting on it), `acceptanceEvidence`.
 * - Templates: `createTemplate`, `publishTemplateVersion`, `listTemplates`, `getTemplate`,
 *   `mergeFields`; `generateDocument(ctx, { templateId, templateVersionId?, personId? |
 *   relationshipId?, legalEntityId?, values? })`. Merge Fields: `defineMergeField` and
 *   `registerMergeField` from a composition file.
 * - Policies: `createPolicy`, `publishPolicyVersion`, `addPolicyMembers`, `removePolicyMember`,
 *   `listPolicies`, `policyStatus` (who accepted the version in force), `policyMemberCandidates`.
 * - Ports: `registerSignatureProvider` (a Host-supplied provider of qualified signatures; none is
 *   built in); `./ports.ts` (`documents.acceptanceLevels`) for Country Packs.
 *
 * On behalf, ceremonies and Required Signers:
 *
 * - `recordAcceptanceOnBehalf(ctx, { acceptanceId, outcome: 'signed' | 'refused' | 'unable',
 *   signedDocument?, signedOn?, witnesses?, note? })` under `huvela.documents.manage`: a hand-signed
 *   copy, scanned, completes the request (method `recorded_on_behalf`, the recorder named from the
 *   session); a refusal or an inability closes it not accepted (`documents.acceptance.declined.v1`).
 * - `acceptanceBundleToShow(ctx, { acceptanceIds, locale? })` and `acceptBundle(ctx, { acceptanceIds,
 *   ceremony })`: one ceremony and one gesture completing several pending requests of one Person,
 *   each with its own Acceptance, statement and hash; `ceremony` is `{ means: 'in_app', hash,
 *   locale?, confirmed }` (the Person) or `{ means: 'on_behalf', outcome, signedDocument, … }` (one
 *   signed copy for all). Fails as a whole when one request is no longer pending.
 * - `requireSigners(ctx, { versionId, signers })`, `signerStates(ctx, { versionId })` (each signer
 *   pending, signed, refused, unable, superseded or withdrawn, and the means: `in_app`, `provider`,
 *   `on_behalf`) and `recordSignature(ctx, { signerId, means: 'on_behalf', … })`.
 * - For a module that authorized the write in its own command: `recordOnBehalfFor`,
 *   `requireSignersFor`, `signerFacts`; and for one that acts for the Organization (a Movement's
 *   amendment when its case is approved): `generateDocumentFor`, `requestAcceptanceFor`,
 *   `withdrawAcceptanceFor`, without the caller's `huvela.documents.manage`; and `storeDocumentFor`
 *   (a review's Result Document released by its Reviewing Manager).
 *
 * Write-only uploads and the clinical review (ADR 0152):
 *
 * - `writeOnly: true` on `storeDocument`, `storeVersion`, `fulfilRequest` and `submitOwnDocument`:
 *   the version's uploader is never served it (`readLink` refuses with `write_only`); `myDocuments`
 *   lists such files under `sent` (type, when, review state), never among `documents`.
 * - A person's own upload into a `health_occupational` Document leaves it `clinicalReview:
 *   'pending'`; its draft cannot be issued until a staff member ran `confirmNonClinical(ctx, {
 *   documentId })` or `flagClinical(ctx, { documentId })`. Flagging (allowed on any Document not
 *   already clinical) raises its class to `health_clinical`, so readers without it no longer see
 *   it. Both are audited; both take the Document's version last read.
 *
 * Hidden: the hash of exactly what was shown and the check that the screen showed it; the instant,
 * locale, authentication method, hashed address and user agent; the canonical record hashed into
 * the Evidence Chain and the immutable rows; the level a type needs and its raise by the pack;
 * superseding pending requests when a newer version is issued; the escaped HTML rendering, the
 * renderer version and the input snapshot of generated Documents. Never exposed: accepting for
 * someone else, Acceptance as an approval or a consent, editing a published template version, free
 * merge expressions.
 *
 * For the intranet, the services area and other readers of content:
 *
 * - `acceptanceStates(ctx, { policyId, personIds }) → Record<personId, 'accepted' | 'pending' |
 *   'not_required'>`: the Follow-up List's narrow read of one policy's version in force, declared as
 *   a reader in the Processing Registry. Never the level, the instant, the method or earlier
 *   versions. The caller decided who may see the Persons it names.
 * - `readLinks(ctx, { documentVersionIds, rendition?, inline? })`: read links for a page of versions
 *   in one call, each checked as `readLink` checks one (the subject authorizer asked once per
 *   record); what the reader may not see is left out of the answer.
 * - Renditions inside one version: `storeDocument` and `storeVersion` take `renditions: { display?,
 *   thumb? }` (images only, stored with the version and immutable with it); `readLink` and
 *   `readLinks` take `rendition: 'original' | 'display' | 'thumb'`.
 * - Document types `intranet_attachment` and `library_item`, which hold `internal_content` only.
 * - The event `documents.policy.published.v1` (`policyPublished`), once per published version.
 * - A policy's member list: `createPolicy(..., { members: { list: [{ personId? | relationshipId? }] }
 *   | { audience: { audienceId, version } } })`; an Audience's members are stored at each
 *   publication, and `publishPolicyVersion` may move to a newer version of the same Audience.
 *
 * Hidden: that `acceptanceStates` reads the Acceptances table; where and how renditions are stored.
 *
 * The acceptance screens:
 *
 * - `policyStatus` also returns `versions`: for every published version, newest first, the member
 *   list counted by `FollowUpState` (`accepted`, `pending`, `not_applicable`, `no_sign_in`,
 *   `kiosk_only`) over everyone on it, the members inside the reader's population by name with
 *   their state, and how many of each state are outside it (`hidden`).
 * - A request view carries `versionNumber`, and its Acceptance carries `authenticationMethod`, for
 *   the receipt a person sees after accepting.
 *
 * Hidden: whether a member can sign in (the access module's links, read now); `kiosk_only` is
 * always zero, because the follow-up does not ask the `devices` module who can identify at a kiosk.
 *
 * At a kiosk, and signing generated files:
 *
 * - `kioskAcceptanceToShow(ctx, { requestId, code, pin, locale? })` and `acceptAtKiosk(ctx, {
 *   requestId, code, pin, contentHash, locale?, confirmed })`, for the device principal of a kiosk
 *   holding a capability that identifies a worker: each runs the `devices` identification with the
 *   worker's identifier and PIN, answers its `Refusal` as a value, and otherwise shows or records
 *   an acknowledgement of the identified worker's own request (method `kiosk_pin`, with the
 *   Device). Refused above `acknowledgement` (`KIOSK_LEVELS`) and for another worker's request.
 * - `SignatureProvider.signDetached(bytes, holder, scope)` beside `start`, with the certificates it
 *   holds (`holders`); `signDetached(ctx, { bytes, holder: 'developer' | 'employer',
 *   legalEntityId? })` answers a detached CAdES signature, or a typed `unsupported` while no
 *   provider holds that certificate; `detachedSigning(holder)` asks beforehand.
 *
 * Hidden: the identification ceremony inside the command (so a request in the input proves
 * nothing), the Device in the Acceptance's canonical record, which provider signs.
 */
export { DOCUMENT_STATES, EXPIRY_LEAD_DAYS, EXPIRY_STATUSES, REQUEST_STATES, VERSION_ORIGINS, VERSION_STATES } from './domain/lifecycle';
export type { DocumentState, ExpiryStatus, RequestState, VersionOrigin, VersionState } from './domain/lifecycle';
export { FILE_LIMITS, GENERATED_TYPES, UPLOAD_TYPES } from './domain/files';
export type { GeneratedType, MediaType, UploadType } from './domain/files';
export { READ_LINK_SECONDS } from './storage';
export type { DocumentFile, FileBytes, ReadLink, UploadedFile } from './storage';
export {
  DEFAULT_RETENTION_RULE, DOCUMENT_ACTIVITY, READ_LINKS_LIMIT, documentFacts, documentsOf, expiringDocuments, getDocument, issueVersion, readLink, readLinks,
  registerUploadGuard, rejectVersion, storeDocument, storeDocumentFor, storeVersion,
} from './documents';
export type {
  Anchors as DocumentAnchors, DocumentDetail, DocumentSubject, DocumentView, DocumentsOfInput, ExpiringInput, GetDocumentInput, ReadLinkInput,
  ReadLinksInput, RenditionFiles, ReviewInput, SentDocument, StoreDocumentInput, StoreVersionInput, UploadGuard, UploadRules, VersionView,
} from './documents';
export { DERIVED_RENDITIONS, RENDITIONS, TYPE_CLASSES } from './domain/renditions';
export type { DerivedRendition, Rendition } from './domain/renditions';
export { ACCEPTANCE_STATES, FOLLOW_UP_STATES, POLICY_MEMBER_SOURCES } from './domain/members';
export type { AcceptanceState, FollowUpState, PolicyMemberSource } from './domain/members';
export { cancelRequest, fulfilRequest, myDocuments, openRequestFor, requestDocument, requestFacts, requestStatus, requestsOf, submitForReview } from './requests';
export type { FulfilRequestInput, MyDocuments, RequestDocumentInput, RequestView } from './requests';
export {
  MY_ACCEPTANCES_PAGE, MY_DOCUMENTS_PAGE, acceptanceKind, acceptanceRequestKind, acceptanceRequestedType, documentEntity, documentKind, documentPolicyKind,
  documentRequestKind, documentRequestedType, documentTemplateKind, documentType,
} from './kinds';
export { registerDocuments } from './registration';
export { acceptanceRecorded, policyPublished } from './events';
export { ACCEPTANCE_LEVELS, ACCEPTANCE_REQUEST_STATES, AUTHENTICATION_METHODS, BUILT_IN_LEVELS, KIOSK_LEVELS, STATEMENT_LOCALES } from './domain/acceptance';
export type { AcceptanceLevel, AcceptanceRequestState, AuthenticationMethod, StatementLocale } from './domain/acceptance';
export { RENDERER_VERSION } from './domain/templates';
export {
  acceptDocument, acceptanceEvidence, acceptanceStatus, acceptanceToShow, acceptanceToShowFor, acceptancesFor, myAcceptances, pendingAcceptanceCount, pendingAcceptances,
  requestAcceptance, requestAcceptanceFor, seedAcceptedRequest, withdrawAcceptanceFor, withdrawAcceptanceRequest,
} from './acceptance';
export type {
  AcceptInput, AcceptanceContent, AcceptanceEvidence, AcceptanceRequestView, AcceptanceSummary, AcceptanceToShow, MyAcceptances, RequestAcceptanceInput,
  SubjectAcceptance,
} from './acceptance';
export {
  BUILT_IN_FIELDS, type TemplateRenderPolicy, createTemplate, createTemplateFor, defineMergeField, generateDocument, generateDocumentFor, getTemplate, listTemplates, mergeFields, previewDocumentFor, publishTemplateVersion,
  registerMergeField, templatesOfType,
} from './templates';
export type {
  CreateTemplateInput, GenerateDocumentInput, MergeField, MergeFieldView, TemplateDetail, TemplateOfType, TemplateVersionView, TemplateView,
} from './templates';
export {
  ACCEPTANCE_STATES_LIMIT, POLICY_TYPE, acceptanceStates, addPolicyMembers, createPolicy, listPolicies, policyMemberCandidates, policyStatus,
  publishPolicyVersion, removePolicyMember,
} from './policies';
export type {
  AudienceRef, CreatePolicyInput, FollowUpPerson, PolicyMember, PolicyMemberStatus, PolicyMembers, PolicyStatus, PolicyVersionFollowUp, PolicyView,
  PublishPolicyInput,
} from './policies';
export { SIGNING_HOLDERS, detachedSigning, registerSignatureProvider, signDetached } from './signatures';
export { BUNDLE_LIMIT, ON_BEHALF_OUTCOMES, WITNESS_LIMIT } from './domain/acceptance';
export type { OnBehalfOutcome } from './domain/acceptance';
export { SIGNATURE_MEANS, SIGNER_STATES } from './domain/signers';
export type { SignatureMeans, SignerState } from './domain/signers';
export { acceptanceDeclined } from './events';
export { SIGNED_COPY_TYPE, acceptBundle, acceptanceBundleToShow, kioskBundleToShow, recordAcceptanceOnBehalf, recordOnBehalfFor } from './on-behalf';
export type {
  AcceptBundleInput, BundleCeremony, BundleResult, BundleToShow, OnBehalfRecord, OnBehalfView, RecordOnBehalfInput, SignedDocument,
} from './on-behalf';
export { recordSignature, requireSigners, requireSignersFor, signerFacts, signerStates } from './signers';
export type { RecordSignatureInput, RequireSignersInput, SignerInput, SignerStates, SignerView } from './signers';
export { registerSubjectAuthorizer } from './subjects';
export type { SubjectAction, SubjectAuthorizer, SubjectDecision } from './subjects';
export type { DetachedSignature, SignDetachedInput, SignatureProvider, SignatureStart, SigningHolder, SigningScope } from './signatures';
export { acceptAtKiosk, kioskAcceptanceToShow } from './kiosk';
export type { KioskAcceptInput, KioskAcceptance, KioskShowInput, KioskToShow, KioskWorker } from './kiosk';
export * as documentsInputs from './inputs';
export { classOfOwnUpload, submitOwnDocument } from './own';
export { confirmNonClinical, flagClinical } from './clinical';
export type { ClinicalReviewInput, ClinicalReviewResult } from './clinical';
export { CLINICAL_REVIEW_STATES } from './domain/clinical';
export type { ClinicalReview } from './domain/clinical';
export { acceptancesGivenBy } from './given';
export type { GivenAcceptance } from './given';
export type { SubmitOwnInput } from './own';
export { issuedAttachedImages, readAttachedImage, storeAttachedDocument } from './attached';
export { eraseAttachedDocuments } from './erasure';
export type { AttachedDocumentInput } from './attached';
