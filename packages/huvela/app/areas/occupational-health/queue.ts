import { type ListPage, useHuvelaList, useHuvelaListState } from '../../kernel/screens';

export interface QueueRow {
  id: string;
  name: string | null;
  type: string;
  state: string;
  date: string | null;
  value?: string | null;
  version?: number;
  statement?: string | null;
  canAdvance?: boolean;
  canAnswer?: boolean;
  restrictionReview?: boolean;
  answer?: string | null;
  relationshipId?: string | null;
}

export function useHealthQueue(path: string, views: readonly [string, ...string[]]) {
  const list = useHuvelaListState({ filters: {} });
  const view = ref(views[0]);
  return { list, view, views, query: useHuvelaList<ListPage<QueueRow>>(`/api/huvela/ui/occupational-health/${path}`, list, () => ({ view: view.value })) };
}

export type HealthQueue = ReturnType<typeof useHealthQueue>;
