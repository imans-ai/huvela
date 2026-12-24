/**
 * Server entry point of the `governance` area (ADR 0011): the screens a privacy officer and an
 * auditor use to see that Huvela can be trusted, on top of the privacy, audit and access kernels.
 *
 * The module's only public surface (ADR 0010): other code imports `server/areas/governance` and
 * nothing below it; Country Packs import `./ports.ts`.
 *
 * - **Data-subject requests**: `openRequest` (protocol, deadline), `exportRequest` (what Huvela holds
 *   about the person, logged), `closeRequest` (outcome and answer), `listRequests`, `getRequest`.
 * - **Consent** for optional processing only, proved by an Acceptance or by evidence staff recorded
 *   (ADR 0072): `recordConsent`, `withdrawConsent`, `listConsents`, `consentProofs`. An area owns a
 *   purpose with `registerConsentPurpose({ code, owner, capability })` (composition only) and
 *   records and withdraws its consents under that capability; it hears `consentWithdrawn`
 *   (`governance.consent.withdrawn.v1`) and `consentExpired` (`governance.consent.expired.v1`,
 *   from due work on the expiry day) and ends the purpose.
 * - **Subject Locators**: `registerSubjectLocator({ id, locate })` (composition only), and
 *   `locateSubject(ctx, { email?, phone? })` for the intake of a request that arrives with only a
 *   contact.
 * - **Incident records**: `recordIncident`, `assessIncident`, `noteIncidentCommunication`,
 *   `closeIncident`, `listIncidents`, `getIncident`.
 * - **Retention and the processing record**, the privacy kernel's: `legalHolds`, `placeHold`,
 *   `liftHold`; `disposalBatches`, `disposalBatch`, `proposeDisposal`, `approveDisposal`;
 *   `processingRegistry`, `setProcessingOverlay`.
 * - **Lists**: `searchRequests`, `searchConsents`, `searchIncidents`, `searchHolds`,
 *   `searchDisposal` and `searchRegistry` take the list grammar's `q`, filters, period and page
 *   over the reads above and answer one page with the total.
 * - **The Ethics channel's intake**: `referToEthics(ctx, { source: { area, ref?
 *   }, text?, shareReporter, reporterPersonId? })` → `{ referralId }`, the one port through which
 *   `services`, `intranet`, `climate` and `safety` hand a matter over (the record or a non-empty
 *   text; the reporter only with consent, stored apart); `ethicsChannelStatus(ctx, { legalEntityId
 *   })` → `{ configured, receiving, address }`, no case data, for the harassment-prevention duty's
 *   evidence slot and for the areas that show the channel's address. The handlers'
 *   (`huvela.ethics.handle`): `ethicsChannel`, `saveEthicsChannel`, `listEthicsReferrals`,
 *   `getEthicsReferral`, `takeUpEthicsReferral`.
 * - **Viewers**: `listAuditTrail`, `listAccessLog` (needs a reason, and is itself logged), each a
 *   page of the list grammar with `auditTrailFilters` and `accessLogFilters` for what their filters
 *   offer; `verifyChain`, `deliveryFailures`; `governanceOverview` for the landing.
 *
 * Hidden: deadline computation through the Country Pack and the calendar (the earliest of the Legal
 * Entities a record spans); protocol numbering; calling the privacy and audit kernels; the access
 * projection over its own lists and over the logs, which are personal data. Never exposed: consent
 * as a basis for anything mandatory, values of sensitive Data Classes in the viewers, an edit of
 * any log.
 */
export { closeRequest, exportRequest, getRequest, listRequests, openRequest } from './requests';
export type { CloseRequestInput, OpenRequestInput, RequestView } from './requests';
export { consentProofs, listConsents, recordConsent, withdrawConsent } from './consents';
export type { ConsentGuardian, ConsentView, RecordConsentInput } from './consents';
export { registerConsentPurpose } from './purposes';
export type { ConsentPurpose } from './purposes';
export { consentExpired, consentWithdrawn } from './events';
export { locateSubject, registerSubjectLocator } from './locators';
export type { LocatedRecord, LocatedSubject, LocatorContact, SubjectLocation, SubjectLocator } from './locators';
export { ACCEPTED_MEANS, CONSENT_GIVERS, CONSENT_MEANS } from './domain/consent';
export type { ConsentGiverKind, ConsentMeans, ConsentState } from './domain/consent';
export { assessIncident, closeIncident, getIncident, listIncidents, noteIncidentCommunication, recordIncident } from './incidents';
export type { IncidentDutyView, IncidentView, RecordIncidentInput } from './incidents';
export { disposalBatch, disposalBatches, legalHolds } from './retention';
export type { DisposalBatchItem, DisposalItem, HoldItem } from './retention';
export { approveDisposal, liftHold, placeHold, processingRegistry, proposeDisposal, setProcessingOverlay } from '../../kernel/privacy';
export { accessLogFilters, auditTrailFilters, deliveryFailures, listAccessLog, listAuditTrail, verifyChain } from './viewers';
export type { AccessLogInput, AccessLogItem, AuditTrailInput, AuditTrailItem, LogActor, LogListInput } from './viewers';
export { searchConsents, searchDisposal, searchHolds, searchIncidents, searchRegistry, searchRequests } from './lists';
export type { ConsentListInput, DisposalListInput, GovernanceListInput, HoldListInput, IncidentListInput, RegistryListInput, RequestListInput } from './lists';
export { governanceOverview } from './overview';
export type { GovernanceOverview } from './overview';
export { INCIDENT_DUTIES, INCIDENT_STATES } from './domain/incidents';
export type { DutyStanding, IncidentDuty, IncidentState } from './domain/incidents';
export { REQUEST_CHANNELS, REQUEST_OUTCOMES, REQUEST_RIGHTS, REQUEST_STATES } from './domain/requests';
export type { RequestChannel, RequestOutcome, RequestRight, RequestStanding, RequestState } from './domain/requests';
export type { StoredDeadline } from './deadline-types';
export { ethicsChannel, ethicsChannelStatus, saveEthicsChannel } from './ethics/channel';
export type { EthicsChannelView, SaveEthicsChannelInput } from './ethics/channel';
export { getEthicsReferral, listEthicsReferrals, referToEthics, takeUpEthicsReferral } from './ethics/referrals';
export type { EthicsReferralItem, EthicsReferralView, ReferToEthicsInput } from './ethics/referrals';
export { ETHICS_SOURCES, REFERRAL_STATES } from './ethics/domain/ethics';
export type { ChannelStatus, EthicsSource, ReferralRecord, ReferralState } from './ethics/domain/ethics';
export { registerGovernance } from './registration';
export * as governanceInputs from './inputs';
