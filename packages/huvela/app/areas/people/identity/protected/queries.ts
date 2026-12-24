/**
 * The composables of the `identity/protected` client group: one per read and one per command of its
 * routes, so tabs and sections never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { DeclarationAnswer, DeclarationSource, ProtectedRecord, QuotaBasis, QuotaStatus, SelfIdentification, SelfIdentificationQuestion } from './types';

const BASE = '/api/huvela/ui/people';

export interface DeclarationPayload {
  readonly legalEntityId: string;
  readonly field: string;
  readonly answer: DeclarationAnswer;
  readonly value: string | null;
  readonly source: DeclarationSource;
  readonly declaredOn: string;
}

export interface QuotaPayload {
  readonly legalEntityId: string;
  readonly status: QuotaStatus;
  readonly basis: {
    readonly kind: 'transcribed';
    readonly qualification: QuotaBasis | null;
    readonly assessorName: string;
    readonly council: string;
    readonly registration: string;
    readonly file: { readonly name: string; readonly content: string };
  } | null;
  readonly assessedOn: string;
  readonly validUntil: string | null;
}

export interface SelfIdentificationPayload {
  readonly answers: readonly { readonly question: SelfIdentificationQuestion; readonly answer: 'not_asked' | 'declined' | 'value'; readonly value: string | null }[];
}

export function useProtectedRecord(personId: MaybeRefOrGetter<string>): HuvelaQuery<ProtectedRecord> {
  return useHuvelaQuery<ProtectedRecord>(() => `${BASE}/persons/${toValue(personId)}/protected`);
}

export function useRecordDeclaration(personId: MaybeRefOrGetter<string>): HuvelaCommand<DeclarationPayload, ProtectedRecord> {
  return useHuvelaCommand<DeclarationPayload, ProtectedRecord>('POST', () => `${BASE}/persons/${toValue(personId)}/statutory-declarations`);
}

export function useRecordQuotaEligibility(personId: MaybeRefOrGetter<string>): HuvelaCommand<QuotaPayload, ProtectedRecord> {
  return useHuvelaCommand<QuotaPayload, ProtectedRecord>('POST', () => `${BASE}/persons/${toValue(personId)}/quota-eligibility`);
}

export function useMySelfIdentification(): HuvelaQuery<SelfIdentification> {
  return useHuvelaQuery<SelfIdentification>(`${BASE}/me/self-identification`);
}

export function useRecordSelfIdentification(): HuvelaCommand<SelfIdentificationPayload, SelfIdentification> {
  return useHuvelaCommand<SelfIdentificationPayload, SelfIdentification>('PUT', `${BASE}/me/self-identification`);
}

export function useWithdrawSelfIdentification(): HuvelaCommand<Record<string, never>, SelfIdentification> {
  return useHuvelaCommand<Record<string, never>, SelfIdentification>('POST', `${BASE}/me/self-identification/withdraw`);
}
