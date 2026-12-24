/** The `handoff` group's reads and commands, as screens use them. */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { HandoffView } from './types';

const BASE = '/api/huvela/ui/worktime';

export function useHandoffs() {
  return useHuvelaQuery<HandoffView[]>(`${BASE}/handoffs`, { isEmpty: rows => rows.length === 0 });
}

export const useAcceptHandoff = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ note?: string | null }, HandoffView>('POST', () => `${BASE}/handoffs/${toValue(id)}/accept`);
export const useExportHandoff = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<Record<string, never>, { fileName: string; content: string; sha256: string; rows: number }>('POST', () => `${BASE}/handoffs/${toValue(id)}/export`);
