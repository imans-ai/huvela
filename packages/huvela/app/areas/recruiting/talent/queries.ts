import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const base = '/api/huvela/ui/recruiting/talent';

export interface PoolRow {
  id: string;
  name: string | null;
  personId: string;
  legalEntityId: string;
  state: 'invited' | 'active';
  headline: string | null;
  textVersionId: string | null;
  expiresOn: string | null;
  renewalDue: boolean;
  version: number;
}

interface ProspectRow {
  id: string;
  name: string | null;
  legalEntityId: string;
  noticeDueOn: string;
  silenceDueOn: string | null;
  noticeSentOn: string | null;
  version: number;
}

export type TalentAction = 'prospect' | 'invite' | 'notice' | 'consent' | 'withdraw' | 'suppress';

export function useTalentSearch(search: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<PoolRow[]>(() => `${base}/search?search=${encodeURIComponent(toValue(search))}`, { isEmpty: rows => rows.length === 0 });
}

export function usePoolReview() {
  return useHuvelaQuery<{ memberships: PoolRow[]; prospects: ProspectRow[] }>(`${base}/review`, { isEmpty: result => !result.memberships.length && !result.prospects.length });
}

export function usePoolProfile(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<{ headline: string | null; summary: string | null; experience: { title: string; organization: string | null }[] }>(
    () => `${base}/profile?personId=${encodeURIComponent(toValue(personId))}`,
  );
}

export function useTalentAction(action: MaybeRefOrGetter<TalentAction>) {
  return useHuvelaCommand<Record<string, string | boolean>, object>('POST', () => `${base}/${toValue(action)}`);
}
