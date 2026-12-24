/** The composable of the career-history routes: one per audience, chosen by the source. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../../kernel/screens';
import type { CareerHistoryView, HistorySource } from './types';

const BASE = '/api/huvela/ui/people';

function pathOf(source: HistorySource): string {
  switch (source.view) {
    case 'hr':
      return `${BASE}/persons/${source.personId}/history`;
    case 'team':
      return `${BASE}/team/${source.relationshipId}/history`;
    case 'self':
      return `${BASE}/me/history`;
  }
}

/** The career history of a source; `includeAll` (HR only) adds Corrections and cancelled Movements. */
export function useCareerHistory(source: MaybeRefOrGetter<HistorySource>, includeAll: MaybeRefOrGetter<boolean> = false): HuvelaQuery<CareerHistoryView> {
  return useHuvelaQuery<CareerHistoryView>(() => pathOf(toValue(source)), {
    query: () => (toValue(source).view === 'hr' && toValue(includeAll) ? { includeAll: 'true' } : {}),
    isEmpty: data => data.chapters.every(chapter => chapter.entries.length === 0),
  });
}
