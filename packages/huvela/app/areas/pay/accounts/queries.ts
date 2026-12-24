/** The composables of the payment account screens. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AccountRequestView } from './types';

const BASE = '/api/huvela/ui/pay/accounts';

/** The requests to decide first, then the latest decided ones. */
export function useAccountRequests(state: MaybeRefOrGetter<'pending' | 'decided'>): HuvelaQuery<readonly AccountRequestView[]> {
  return useHuvelaQuery<readonly AccountRequestView[]>(BASE, {
    query: () => ({ state: toValue(state) }),
    isEmpty: rows => rows.length === 0,
  });
}

export interface RequestAccountInput {
  readonly relationshipId: string;
  readonly scheme: string;
  readonly details: Readonly<Record<string, string>>;
  readonly holderConfirmed: boolean;
  readonly effectiveFrom: string | null;
  readonly note: string | null;
}

/** The worker's own request (`own`), or HR's on the worker's behalf, for a Person. */
export function useRequestAccountChange(target: MaybeRefOrGetter<{ own: true } | { own: false; personId: string }>): HuvelaCommand<RequestAccountInput, AccountRequestView> {
  return useHuvelaCommand<RequestAccountInput, AccountRequestView>('POST', () => {
    const value = toValue(target);
    return value.own ? '/api/huvela/ui/pay/me/account' : `/api/huvela/ui/pay/persons/${value.personId}/account`;
  });
}

export interface DecideAccountInput {
  readonly requestId: string;
  readonly outcome: 'approved' | 'rejected';
  readonly verificationNote: string | null;
  readonly comment: string | null;
}

export function useDecideAccountChange(id: MaybeRefOrGetter<string>): HuvelaCommand<DecideAccountInput, AccountRequestView> {
  return useHuvelaCommand<DecideAccountInput, AccountRequestView>('POST', () => `${BASE}/${toValue(id)}/decide`);
}
