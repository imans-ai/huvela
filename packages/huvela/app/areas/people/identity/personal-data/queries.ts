/**
 * The composables of the `identity/personal-data` client group: one per read and one per command
 * of its routes, so pages and tabs never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import {
  type HuvelaCommand, type HuvelaQuery, type ListFilterSpec, type ListFilters, type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery,
} from '../../../../kernel/screens';
import type {
  ChangeKind, ChangeRequest, ChangeRequestDetail, ChangeRequestQueue, ChangeResult, FieldGroup, FieldGroupPolicies, MyPersonalData, PersonalData, Policy,
} from './types';

const BASE = '/api/huvela/ui/people';

/** A file as the routes take it: its name and its bytes in base64. */
export interface UploadFile {
  readonly name: string;
  readonly content: string;
}

export interface ChangePayload {
  readonly group: FieldGroup;
  readonly values: Readonly<Record<string, unknown>>;
  readonly kind?: ChangeKind;
  readonly effectiveDate?: string | null;
  readonly evidence?: readonly UploadFile[];
  readonly expectedRevision: string;
  readonly note?: string | null;
}

export interface ResubmitPayload {
  readonly values?: Readonly<Record<string, unknown>> | null;
  readonly effectiveDate?: string | null;
  readonly evidence?: readonly UploadFile[];
  readonly note?: string | null;
  readonly expectedRevision: string;
}

export interface DecisionPayload {
  readonly outcome: 'approved' | 'rejected' | 'returned';
  readonly comment?: string | null;
  readonly kind?: ChangeKind | null;
}

/** The signed-in person's own record. */
export function useMyPersonalData(): HuvelaQuery<MyPersonalData> {
  return useHuvelaQuery<MyPersonalData>(`${BASE}/me/personal-data`);
}

/** A Person's personal data, as the viewer may see it. */
export function usePersonalData(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonalData> {
  return useHuvelaQuery<PersonalData>(() => `${BASE}/persons/${toValue(personId)}/personal-data`);
}

/** The person changes, or asks to change, a field group of their own data. */
export function useChangeMyPersonalData(): HuvelaCommand<ChangePayload, ChangeResult> {
  return useHuvelaCommand<ChangePayload, ChangeResult>('POST', `${BASE}/me/personal-data`);
}

/** HR edits a field group of a Person's data, with a reason. */
export function useChangePersonalData(personId: MaybeRefOrGetter<string>): HuvelaCommand<ChangePayload, ChangeResult> {
  return useHuvelaCommand<ChangePayload, ChangeResult>('POST', () => `${BASE}/persons/${toValue(personId)}/personal-data`);
}

export function useWithdrawChangeRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, ChangeRequest> {
  return useHuvelaCommand<Record<string, never>, ChangeRequest>('POST', () => `${BASE}/change-requests/${toValue(requestId)}/withdraw`);
}

export function useResubmitChangeRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<ResubmitPayload, ChangeRequest> {
  return useHuvelaCommand<ResubmitPayload, ChangeRequest>('POST', () => `${BASE}/change-requests/${toValue(requestId)}/resubmit`);
}

export function useDecideChangeRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<DecisionPayload, ChangeRequest> {
  return useHuvelaCommand<DecisionPayload, ChangeRequest>('POST', () => `${BASE}/change-requests/${toValue(requestId)}/decide`);
}

export type QueueFilter = 'open' | 'applied' | 'rejected' | 'withdrawn';
export const QUEUE_STATES: readonly QueueFilter[] = ['open', 'applied', 'rejected', 'withdrawn'];

/** The filters of HR's queue: states (open by default), field groups and the day sent. */
export const QUEUE_FILTERS = {
  state: { kind: 'values' },
  group: { kind: 'values' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const QUEUE_DEFAULTS: Partial<ListFilters<typeof QUEUE_FILTERS>> = { state: ['open'] };

/** One page of HR's queue for its list state (search by the Person's name). */
export function useChangeRequestQueue(list: ListReadState): HuvelaQuery<ChangeRequestQueue> {
  return useHuvelaList<ChangeRequestQueue>(`${BASE}/change-requests`, list);
}

export function useChangeRequestDetail(requestId: MaybeRefOrGetter<string>): HuvelaQuery<ChangeRequestDetail> {
  return useHuvelaQuery<ChangeRequestDetail>(() => `${BASE}/change-requests/${toValue(requestId)}`);
}

export function useFieldGroupPolicies(): HuvelaQuery<FieldGroupPolicies> {
  return useHuvelaQuery<FieldGroupPolicies>(`${BASE}/personal-data/policies`);
}

export function useSetFieldGroupPolicy(): HuvelaCommand<{ group: FieldGroup; policy: Policy | null }, FieldGroupPolicies> {
  return useHuvelaCommand<{ group: FieldGroup; policy: Policy | null }, FieldGroupPolicies>('PUT', `${BASE}/personal-data/policies`);
}
