/**
 * Operation group `leaves` of the `time-off` area, server side (ADR 0032), re-exported by the
 * area's entry point.
 *
 * - Certificates: `submitMyCertificate` (the person, from a phone: tells of a sickness or an
 *   accident and sends the certificate now or later), `submitCertificate` (HR, a manager's paper),
 *   `reviewCertificate`, `openCertificateFile`, `certificateQueue`; the clinical record:
 *   `recordClinicalDetails`, `linkContinuation`.
 * - Sickness and accident as a case: the Benefit Case opens by itself when the absence reaches the
 *   benefit; `recordBenefitStep` records its steps and re-treats the absence; `openReturnCase`,
 *   `updateReturnCase` for the gap after a discharge.
 * - Parental leaves: `previewParentalLeave`, `recordParentalLeave`, `recordParentalEvent`.
 * - Protection Facts: `recordPregnancyNotice`, `confirmProtectionFact`, `dismissProtectionFact`,
 *   the source read `protections(ctx, { relationshipId, date })`, and `protectionFacts(ctx, {
 *   relationshipId, date })` for occupational health, under its own capability.
 * - The return check: `leaveDetail` asks occupational health's `fitnessForReturn` (registered with
 *   `registerFitnessForReturn`; `unknown` while nobody answers) and keeps `pending` (an exam
 *   scheduled) apart from `unknown` (nothing scheduled), on the panel and on an open Return Case.
 * - Certificate retention: one clock per Absence under `time-off.certificates`, from the absence's
 *   last day; disposal deletes that absence's certificates and files.
 * - Window caps: `windowCapCheck` (and `checkWindowCap` for the area's own forms).
 * - For the obligations area: `reportableLeaves(ctx, { legalEntityId, from, to })`.
 * - Screens: `leaveCases`, `leaveDetail`, `myLeaves`.
 * - Events `time-off.benefitCase.updated.v1`, `time-off.returnCase.opened.v1`,
 *   `time-off.protectionFact.changed.v1`; the due work `time-off.benefitRequestDue`,
 *   `time-off.expectedReturn` and `time-off.certificateRetention`; the notification
 *   `time-off.leave_update`.
 * - Ports (`./ports.ts`): `time-off.leaves`, `time-off.reporting`, `time-off.protection`, and
 *   `registerFitnessForReturn` for occupational health.
 *
 * Hidden: the three layers of confidentiality and who reads which; where a certificate file lives;
 * the pack's split and its re-treatment as a Correction; the 60-day aggregation through the
 * clinical link; dataset reading by the date of the event; protection windows; the neutral
 * notification text.
 */
export { certificateQueue, linkContinuation, openCertificateFile, recordClinicalDetails, reviewCertificate, submitCertificate, submitMyCertificate } from './certificates';
export { certificateReviewSettings, certificateSettingsInput, setCertificateReviewMode } from './certificate-settings';
export type { CertificateQueue, CertificateQueueItem, CertificateResult, ReviewCertificateInput, SubmitCertificateInput, SubmitMyCertificateInput } from './certificates';
export { openReturnCase, recordBenefitStep, updateReturnCase } from './benefits';
export type { BenefitCaseResult, BenefitStepInput, OpenReturnCaseInput, UpdateReturnCaseInput } from './benefits';
export { previewParentalLeave, recordParentalEvent, recordParentalLeave } from './parental';
export type { ParentalEventInput, ParentalLeaveInput, ParentalLeaveResult, RecordParentalLeaveInput } from './parental';
export { confirmProtectionFact, dismissProtectionFact, occupationalProtectionWindow, protectionFacts, protections, recordPregnancyNotice } from './protection';
export type { PregnancyNoticeInput, ProtectionFactResult, ProtectionView } from './protection';
export { checkWindowCap, windowCapCheck } from './caps';
export type { CapCheck, CapCheckInput } from './caps';
export { reportableLeaveForObligations, reportableLeaves } from './reporting';
export { occupationalReturnFacts } from './occupational-return';
export type { ReportableLeave, ReportableLeavesInput } from './reporting';
export { leaveCases, leaveDetail, leavePeople, myLeaves } from './reads';
export type {
  BenefitCaseView, ClinicalView, LeaveCase, LeaveCaseFilter, LeaveCasesView, LeaveDetail, LeavePersonMatch, MyCertificate, MyLeaveAbsence, MyLeaves, ParentalView,
  ReturnCaseView,
} from './reads';
export { benefitCaseUpdated, protectionFactChanged, returnCaseOpened } from './events';
export { leaveUpdateType } from './notices';
export { benefitRequestDueWork, expectedReturnWork } from './work';
export { certificateRetentionWork } from './retention';
export { benefitCaseKind, certificateKind, clinicalRecordKind, parentalLeaveKind, protectionFactKind, returnCaseKind } from './kinds';
export { registerTimeOffLeaves } from './registration';
export * as leavesInputs from './inputs';
export type { FitnessAnswer } from './ports';
