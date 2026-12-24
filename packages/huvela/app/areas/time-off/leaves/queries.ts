/**
 * The composables of the `leaves` client group: one per read and one per command of its routes, so
 * pages and panels never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { UploadFile } from './file';
import type {
  BenefitState, CertificateDecision, CertificateQueue, CertificateState, DenialOutcome, FitnessAnswer, LeaveCases, LeaveDetail, LeaveFilter, LeavePersonMatch, MyLeaves,
  ParentRole, ParentalEvent, ParentalPlan, ReturnCaseReason, ReturnCaseState,
} from './types';

const BASE = '/api/huvela/ui/time-off';

export interface CertificateFactsPayload {
  readonly issuedOn?: string | null;
  readonly daysRecommended?: number | null;
  readonly periodFrom?: string | null;
  readonly periodTo?: string | null;
  readonly issuerName?: string | null;
  readonly issuerRegistration?: string | null;
}

export interface MyCertificatePayload extends CertificateFactsPayload {
  readonly absenceId?: string | null;
  readonly startsOn?: string | null;
  readonly endsOn?: string | null;
  readonly workAccident?: boolean;
  readonly file?: UploadFile | null;
}

export interface ReviewPayload extends CertificateFactsPayload {
  readonly decision: CertificateDecision;
  readonly note?: string | null;
  readonly absenceId?: string | null;
}

export interface BenefitStepPayload {
  readonly state: BenefitState;
  readonly protocol?: string | null;
  readonly requestedOn?: string | null;
  readonly decidedOn?: string | null;
  readonly grantedFrom?: string | null;
  readonly grantedUntil?: string | null;
  readonly ceasedOn?: string | null;
  readonly denialOutcome?: DenialOutcome | null;
  readonly note?: string | null;
  readonly evidence?: UploadFile | null;
}

export interface ParentalPayload {
  readonly relationshipId: string;
  readonly event: ParentalEvent;
  readonly role: ParentRole;
  readonly expectedOn?: string | null;
  readonly eventOn?: string | null;
  readonly leaveStart: string;
  readonly extensionRequested?: boolean;
  readonly hospitalisationFrom?: string | null;
  readonly dischargedOn?: string | null;
  readonly note?: string | null;
  readonly evidence?: UploadFile | null;
  readonly previewToken?: string | null;
}

/** The leave cases of the viewer's population. */
export function useLeaveCases(filter: MaybeRefOrGetter<LeaveFilter>): HuvelaQuery<LeaveCases> {
  return useHuvelaQuery<LeaveCases>(`${BASE}/leaves`, { query: () => ({ filter: toValue(filter) }), isEmpty: data => data.items.length === 0 });
}

/** The leave panel of one absence. */
export function useLeaveDetail(absenceId: MaybeRefOrGetter<string>): HuvelaQuery<LeaveDetail> {
  return useHuvelaQuery<LeaveDetail>(() => `${BASE}/leaves/absences/${toValue(absenceId)}`);
}

/** The certificate review queue. */
export function useCertificateQueue(state: MaybeRefOrGetter<'open' | 'accepted' | 'rejected'>): HuvelaQuery<CertificateQueue> {
  return useHuvelaQuery<CertificateQueue>(`${BASE}/certificates`, { query: () => ({ state: toValue(state) }), isEmpty: data => data.items.length === 0 });
}

/** The person's own leaves, certificates and protections. */
export function useMyLeaves(): HuvelaQuery<MyLeaves> {
  return useHuvelaQuery<MyLeaves>(`${BASE}/me/leaves`);
}

/** The person tells of a sickness or an accident and sends the certificate. */
export function useSubmitMyCertificate(): HuvelaCommand<MyCertificatePayload, { id: string; absenceId: string | null }> {
  return useHuvelaCommand<MyCertificatePayload, { id: string; absenceId: string | null }>('POST', `${BASE}/me/certificates`);
}

/** The person gives notice of a pregnancy. */
export function useGivePregnancyNotice(): HuvelaCommand<{ confirmedOn: string; expectedOn?: string | null; note?: string | null }, { id: string }> {
  return useHuvelaCommand<{ confirmedOn: string; expectedOn?: string | null; note?: string | null }, { id: string }>('POST', `${BASE}/me/pregnancy-notice`);
}

/** The reviewer decides a certificate. */
export function useReviewCertificate(certificateId: MaybeRefOrGetter<string>): HuvelaCommand<ReviewPayload, { id: string; reviewState: CertificateState; version: number }> {
  return useHuvelaCommand<ReviewPayload, { id: string; reviewState: CertificateState; version: number }>('POST', () => `${BASE}/certificates/${toValue(certificateId)}/review`);
}

/** A short-lived link to a certificate file, with the reason. */
export function useOpenCertificateFile(certificateId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, { url: string }> {
  return useHuvelaCommand<{ reason: string }, { url: string }>('POST', () => `${BASE}/certificates/${toValue(certificateId)}/file`);
}

/** Records the next step of a Benefit Case. */
export function useRecordBenefitStep(benefitCaseId: MaybeRefOrGetter<string>): HuvelaCommand<BenefitStepPayload, { id: string; state: BenefitState; returnCaseId: string | null }> {
  return useHuvelaCommand<BenefitStepPayload, { id: string; state: BenefitState; returnCaseId: string | null }>('POST', () => `${BASE}/leaves/benefit-cases/${toValue(benefitCaseId)}/steps`);
}

/** Opens a Return Case on an absence. */
export function useOpenReturnCase(absenceId: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: ReturnCaseReason; fitness?: FitnessAnswer | null; note?: string | null }, { id: string }> {
  return useHuvelaCommand<{ reason: ReturnCaseReason; fitness?: FitnessAnswer | null; note?: string | null }, { id: string }>('POST', () => `${BASE}/leaves/absences/${toValue(absenceId)}/return-cases`);
}

/** Moves a Return Case. */
export function useUpdateReturnCase(returnCaseId: MaybeRefOrGetter<string>): HuvelaCommand<{ state: ReturnCaseState; fitness?: FitnessAnswer | null; decidedOn?: string | null; note?: string | null }, { id: string }> {
  return useHuvelaCommand<{ state: ReturnCaseState; fitness?: FitnessAnswer | null; decidedOn?: string | null; note?: string | null }, { id: string }>('POST', () => `${BASE}/leaves/return-cases/${toValue(returnCaseId)}`);
}

/** Links an absence to an earlier spell, or removes the link (clinical access). */
export function useLinkContinuation(absenceId: MaybeRefOrGetter<string>): HuvelaCommand<{ continuesAbsenceId: string | null }, { employerPaidDaysUsed: number }> {
  return useHuvelaCommand<{ continuesAbsenceId: string | null }, { employerPaidDaysUsed: number }>('POST', () => `${BASE}/leaves/absences/${toValue(absenceId)}/continuation`);
}

/** Records the diagnosis code with its authorisation (clinical access). */
export function useRecordClinicalDetails(absenceId: MaybeRefOrGetter<string>): HuvelaCommand<{ diagnosisCode: string | null; diagnosisAuthorised: boolean }, { absenceId: string }> {
  return useHuvelaCommand<{ diagnosisCode: string | null; diagnosisAuthorised: boolean }, { absenceId: string }>('POST', () => `${BASE}/leaves/absences/${toValue(absenceId)}/clinical`);
}

/** The pack's plan of a parental leave. */
export function usePreviewParentalLeave(): HuvelaCommand<ParentalPayload, ParentalPlan> {
  return useHuvelaCommand<ParentalPayload, ParentalPlan>('POST', `${BASE}/leaves/parental/preview`);
}

/** Records a parental leave. */
export function useRecordParentalLeave(): HuvelaCommand<ParentalPayload, { absenceId: string; endsOn: string }> {
  return useHuvelaCommand<ParentalPayload, { absenceId: string; endsOn: string }>('POST', `${BASE}/leaves/parental`);
}

/** Confirms or sets aside a proposed Protection Fact. */
export function useDecideProtection(protectionFactId: MaybeRefOrGetter<string>, outcome: 'confirm' | 'dismiss'): HuvelaCommand<{ note?: string | null }, { id: string }> {
  return useHuvelaCommand<{ note?: string | null }, { id: string }>('POST', () => `${BASE}/leaves/protections/${toValue(protectionFactId)}/${outcome}`);
}

/** People matching a name, for HR's leave forms. */
export function useLeavePeople(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly LeavePersonMatch[]> {
  return useHuvelaQuery<readonly LeavePersonMatch[]>(`${BASE}/leaves/people`, { query: () => ({ text: toValue(text) }), isEmpty: data => data.length === 0 });
}
