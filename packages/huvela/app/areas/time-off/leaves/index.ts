/**
 * Operation group `leaves` of the `time-off` area, client side, re-exported by the area's client
 * entry (`app/areas/time-off/index.ts`). Never imports `server/`.
 *
 * - Composables of the routes: `useLeaveCases`, `useLeaveDetail`, `useCertificateQueue`,
 *   `useMyLeaves` and the commands (certificates, Benefit and Return Cases, the clinical record,
 *   parental leaves, Protection Facts).
 * - Components: `LeavePanel` (the leave part of an absence page), `CertificateReviewPanel` (one
 *   certificate in the reviewer's queue), `CertificateUploadForm` (the person, from a phone),
 *   `MyLeavesSection` (the leaves part of For me › My time off), `ParentalLeaveForm`,
 *   `ProtectionList`.
 */
export { default as LeavePanel } from './LeavePanel.vue';
export { default as CertificateReviewPanel } from './CertificateReviewPanel.vue';
export { default as CertificateUploadForm } from './CertificateUploadForm.vue';
export { default as MyLeavesSection } from './MyLeavesSection.vue';
export { default as ParentalLeaveForm } from './ParentalLeaveForm.vue';
export { default as ProtectionList } from './ProtectionList.vue';
export {
  useCertificateQueue, useDecideProtection, useGivePregnancyNotice, useLeaveCases, useLeaveDetail, useLeavePeople, useLinkContinuation, useMyLeaves,
  useOpenCertificateFile, useOpenReturnCase, usePreviewParentalLeave, useRecordBenefitStep, useRecordClinicalDetails, useRecordParentalLeave, useReviewCertificate,
  useSubmitMyCertificate, useUpdateReturnCase,
} from './queries';
export type { BenefitStepPayload, CertificateFactsPayload, MyCertificatePayload, ParentalPayload, ReviewPayload } from './queries';
export { LEAVE_FILTERS, benefitColor, certificateColor } from './types';
export type {
  BenefitCase, BenefitState, Certificate, CertificateQueue, CertificateState, LeaveCase, LeaveCases, LeaveDetail, LeaveFilter, MyLeaves, Protection, ReturnCase,
} from './types';
