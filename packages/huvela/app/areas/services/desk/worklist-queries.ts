/**
 * The worklist, requester panel, Reply Template and routing reads and commands for the screens: one
 * composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery } from '../../../kernel/screens';
import type { RequestResult } from '../requests/types';
import type {
  FilledTemplate, ReplyTemplateView, ReplyTemplatesView, RequesterPanelView, RoutingCondition, RoutingGapView, SaveTemplateInput, ServiceRoutingList,
  ServiceRoutingView, WorklistPage, WorklistView,
} from './worklist-types';

const BASE = '/api/huvela/ui/services';

/** One page of a worklist view for the page's list state. */
export function useWorklist(list: ListReadState, view: MaybeRefOrGetter<WorklistView>) {
  return useHuvelaList<WorklistPage>(`${BASE}/worklist`, list, () => ({ view: toValue(view) }));
}

/** What the agent may know about the person who asked, beside the request. */
export function useRequesterPanel(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<RequesterPanelView>(() => `${BASE}/desk/requests/${encodeURIComponent(toValue(id))}/panel`);
}

/** The Desk's Reply Templates, filled for the request. */
export function useFilledTemplates(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<{ items: readonly FilledTemplate[] }>(() => `${BASE}/desk/requests/${encodeURIComponent(toValue(id))}/templates`, {
    isEmpty: list => list.items.length === 0,
  });
}

/** Claim and assignment of one request. */
export function useAssignment(id: MaybeRefOrGetter<string>) {
  const path = (action: string) => () => `${BASE}/desk/requests/${encodeURIComponent(toValue(id))}/${action}`;
  return {
    claim: useHuvelaCommand<Record<string, never>, RequestResult>('POST', path('claim')),
    assign: useHuvelaCommand<{ personId: string | null }, RequestResult>('POST', path('assign')),
  };
}

/** The Desks the viewer answers and one Desk's Reply Templates. */
export function useReplyTemplates(deskKey: MaybeRefOrGetter<string | null>) {
  return useHuvelaQuery<ReplyTemplatesView>(`${BASE}/reply-templates`, {
    query: () => {
      const key = toValue(deskKey);
      return key ? { deskKey: key } : {};
    },
  });
}

export function useSaveReplyTemplate() {
  return useHuvelaCommand<SaveTemplateInput, ReplyTemplateView>('PUT', `${BASE}/reply-templates`);
}

/** Every Desk Service's routing rules, and what a rule may name. */
export function useServiceRouting() {
  return useHuvelaQuery<ServiceRoutingList>(`${BASE}/routing`, { isEmpty: list => list.items.length === 0 });
}

/** The routing rules whose Desk has no agent covering the people they receive. */
export function useRoutingGaps() {
  return useHuvelaQuery<{ items: readonly RoutingGapView[] }>(`${BASE}/routing/gaps`, { isEmpty: list => list.items.length === 0 });
}

export function useSetRouting(serviceKey: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ rules: readonly { when: RoutingCondition; desk: string }[] }, ServiceRoutingView>(
    'PUT',
    () => `${BASE}/routing/${encodeURIComponent(toValue(serviceKey))}`,
  );
}
