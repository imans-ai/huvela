/** The `bank` group's reads and commands, as screens use them. */
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { BankView, OverviewRow, PlanView } from './types';

const BASE = '/api/huvela/ui/worktime';

export function useMyHourBank() {
  return useHuvelaQuery<{ linked: boolean; bank: BankView | null }>(`${BASE}/me/hour-bank`, { isEmpty: data => data.linked && data.bank === null });
}

export function useHourBankOverview() {
  return useHuvelaQuery<OverviewRow[]>(`${BASE}/hour-bank/overview`, { isEmpty: rows => rows.length === 0 });
}

export function useHourBankPlans() {
  return useHuvelaQuery<PlanView[]>(`${BASE}/hour-bank/plans`);
}

export const usePostManualEntry = () => useHuvelaCommand<{
  relationshipId: string;
  kind: 'credit' | 'debit' | 'opening_balance' | 'reversal';
  seconds?: number;
  earnedOn?: string | null;
  expiresOn?: string | null;
  reason: string;
  documentId?: string | null;
}, unknown>('POST', `${BASE}/hour-bank/manual-entries`);
