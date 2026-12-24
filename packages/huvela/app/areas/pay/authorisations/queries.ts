/** The composables of the Deduction Authorisation and Opposition Record screens. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AuthorisationView, Basis, LimitKind, OppositionChannel, OppositionView } from './types';

const BASE = '/api/huvela/ui/pay/authorisations';
const OPPOSITIONS = '/api/huvela/ui/pay/oppositions';

export function useAuthorisations(): HuvelaQuery<readonly AuthorisationView[]> {
  return useHuvelaQuery<readonly AuthorisationView[]>(BASE, { isEmpty: rows => rows.length === 0 });
}

export function useOppositions(): HuvelaQuery<readonly OppositionView[]> {
  return useHuvelaQuery<readonly OppositionView[]>(OPPOSITIONS, { isEmpty: rows => rows.length === 0 });
}

export interface RecordAuthorisationInput {
  readonly relationshipId: string;
  readonly basis: Basis;
  readonly evidenceDocumentId: string | null;
  readonly agreementId: string | null;
  readonly clauseVersionId: string | null;
  readonly reference: string | null;
  readonly limitKind: LimitKind;
  readonly limitAmount: string | null;
  readonly limitRate: string | null;
  readonly validFrom: string;
  readonly validUntil: string | null;
  readonly note: string | null;
}

export function useRecordAuthorisation(): HuvelaCommand<RecordAuthorisationInput, AuthorisationView> {
  return useHuvelaCommand<RecordAuthorisationInput, AuthorisationView>('POST', BASE);
}

export interface RevokeAuthorisationInput {
  readonly authorisationId: string;
  readonly from: string;
  readonly reason: string;
}

export function useRevokeAuthorisation(id: MaybeRefOrGetter<string>): HuvelaCommand<RevokeAuthorisationInput, AuthorisationView> {
  return useHuvelaCommand<RevokeAuthorisationInput, AuthorisationView>('POST', () => `${BASE}/${toValue(id)}/revoke`);
}

export interface SavePayeeInput {
  readonly authorisationId: string;
  readonly name: string;
  readonly identifier: string | null;
  readonly scheme: string | null;
  readonly details: Readonly<Record<string, string>> | null;
}

export function useSavePayee(id: MaybeRefOrGetter<string>): HuvelaCommand<SavePayeeInput, AuthorisationView> {
  return useHuvelaCommand<SavePayeeInput, AuthorisationView>('POST', () => `${BASE}/${toValue(id)}/payee`);
}

export interface RecordOppositionInput {
  readonly relationshipId: string;
  readonly agreementId: string;
  readonly clauseVersionId: string;
  readonly receivedOn: string;
  readonly channel: OppositionChannel;
  readonly note: string | null;
}

/** HR records an opposition it received; `own` for the worker's own, on "My pay". */
export function useRecordOpposition(own = false): HuvelaCommand<RecordOppositionInput, OppositionView> {
  return useHuvelaCommand<RecordOppositionInput, OppositionView>('POST', own ? '/api/huvela/ui/pay/me/oppositions' : OPPOSITIONS);
}

export interface WithdrawOppositionInput {
  readonly oppositionId: string;
  readonly receivedOn: string;
  readonly channel: OppositionChannel;
  readonly note: string | null;
}

export function useWithdrawOpposition(id: MaybeRefOrGetter<string>): HuvelaCommand<WithdrawOppositionInput, OppositionView> {
  return useHuvelaCommand<WithdrawOppositionInput, OppositionView>('POST', () => `${OPPOSITIONS}/${toValue(id)}/withdraw`);
}
