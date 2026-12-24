/** The composables of the Recurring Pay Element screens and of "My pay"'s records. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AuthorisationView, OppositionView } from '../authorisations/types';
import type { PaymentView } from '../accounts/types';
import type { CommandOrigin, RecurringTerms, RecurringView } from './types';

const BASE = '/api/huvela/ui/pay/recurring';

/** The pay records of one Person, as the Pay tab shows them. */
export interface PayRecordsView {
  readonly personId: string;
  readonly recurring: readonly RecurringView[];
  readonly authorisations: readonly AuthorisationView[];
  readonly payment: PaymentView;
}

/** The person's own pay records, as "My pay" shows them. */
export interface MyPayRecordsView {
  readonly linked: boolean;
  readonly recurring: readonly RecurringView[];
  readonly authorisations: readonly AuthorisationView[];
  readonly oppositions: readonly OppositionView[];
  readonly payment: PaymentView;
}

/** Every line the viewer reaches: in force or scheduled by default, or the ended ones. */
export function useRecurringList(status: MaybeRefOrGetter<'active' | 'ended'>): HuvelaQuery<readonly RecurringView[]> {
  return useHuvelaQuery<readonly RecurringView[]>(BASE, {
    query: () => ({ status: toValue(status) }),
    isEmpty: rows => rows.length === 0,
  });
}

export function usePayRecordsOf(personId: MaybeRefOrGetter<string>): HuvelaQuery<PayRecordsView> {
  return useHuvelaQuery<PayRecordsView>(() => `/api/huvela/ui/pay/persons/${toValue(personId)}/records`, {
    isEmpty: view => view.recurring.length === 0 && view.authorisations.length === 0 && view.payment.relationships.length === 0,
  });
}

export function useMyPayRecords(): HuvelaQuery<MyPayRecordsView> {
  return useHuvelaQuery<MyPayRecordsView>('/api/huvela/ui/pay/me/records');
}

export interface StartRecurringInput {
  readonly relationshipId: string;
  readonly elementId: string;
  readonly origin: CommandOrigin;
  readonly terms: RecurringTerms;
  readonly from: string;
  readonly authorisationId: string | null;
  readonly decisionRef: string | null;
  readonly reason: string | null;
}

export function useStartRecurring(): HuvelaCommand<StartRecurringInput, RecurringView> {
  return useHuvelaCommand<StartRecurringInput, RecurringView>('POST', BASE);
}

export interface ChangeRecurringInput {
  readonly recurringId: string;
  readonly terms: RecurringTerms;
  readonly from: string;
  readonly reason: string | null;
}

export interface EndRecurringInput {
  readonly recurringId: string;
  readonly from: string;
  readonly reason: string;
}

export function useChangeRecurring(id: MaybeRefOrGetter<string>): HuvelaCommand<ChangeRecurringInput, RecurringView> {
  return useHuvelaCommand<ChangeRecurringInput, RecurringView>('POST', () => `${BASE}/${toValue(id)}/change`);
}

export function useEndRecurring(id: MaybeRefOrGetter<string>): HuvelaCommand<EndRecurringInput, RecurringView> {
  return useHuvelaCommand<EndRecurringInput, RecurringView>('POST', () => `${BASE}/${toValue(id)}/end`);
}
