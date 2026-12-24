/**
 * The governance area's composables: its reads. Exported by the area's client entry (`./index.ts`);
 * the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaListState, type HuvelaQuery, type ListFilterSpec, type ListFilters, type ListPage, type ListReadState, useHuvelaList, useHuvelaQuery } from '../../kernel/screens';
import type {
  AccessLogRow, AuditRow, ChainCheck, ConsentPage, ConsentProof, DisposalBatchRow, EthicsChannel, EthicsReferral, EthicsReferralRow, FailedDelivery,
  GovernanceOverview, HoldRow, IncidentRow, LogActor, PersonMatch, Registry, RegistryPage, RequestRow,
} from './types';

const BASE = '/api/huvela/ui/governance';
const listed = <T>(rows: readonly T[]) => rows.length === 0;

/** What needs attention, for the landing. */
export function useGovernanceOverview(): HuvelaQuery<GovernanceOverview> {
  return useHuvelaQuery<GovernanceOverview>(`${BASE}/overview`);
}

/** One page of the data-subject requests the viewer may see, for the list's state. */
export function useRequests(list: ListReadState): HuvelaQuery<ListPage<RequestRow>> {
  return useHuvelaList<ListPage<RequestRow>>(`${BASE}/requests`, list);
}

/** One data-subject request. */
export function useRequest(id: MaybeRefOrGetter<string>): HuvelaQuery<RequestRow> {
  return useHuvelaQuery<RequestRow>(() => `${BASE}/requests/${toValue(id)}`);
}

/** One page of the consents the viewer may see, with the purposes their filter offers. */
export function useConsents(list: ListReadState): HuvelaQuery<ConsentPage> {
  return useHuvelaList<ConsentPage>(`${BASE}/consents`, list);
}

/** The Acceptances a Person gave, to prove a consent; none until a Person is chosen. */
export function useConsentProofs(personId: MaybeRefOrGetter<string>): HuvelaQuery<readonly ConsentProof[]> {
  return useHuvelaQuery<{ items: readonly ConsentProof[] }, readonly ConsentProof[]>(`${BASE}/consents/proofs`, {
    query: () => ({ personId: toValue(personId) || '00000000-0000-0000-0000-000000000000' }),
    select: response => response.items,
    isEmpty: listed,
  });
}

/** One page of the incident records. */
export function useIncidents(list: ListReadState): HuvelaQuery<ListPage<IncidentRow>> {
  return useHuvelaList<ListPage<IncidentRow>>(`${BASE}/incidents`, list);
}

/** One incident record. */
export function useIncident(id: MaybeRefOrGetter<string>): HuvelaQuery<IncidentRow> {
  return useHuvelaQuery<IncidentRow>(() => `${BASE}/incidents/${toValue(id)}`);
}

/** The Ethics channel as its handlers set it; `null` until configured. */
export function useEthicsChannel(): HuvelaQuery<EthicsChannel | null> {
  return useHuvelaQuery<{ channel: EthicsChannel | null }, EthicsChannel | null>(`${BASE}/ethics/channel`, { select: response => response.channel });
}

/** The handlers' worklist of Ethics Referrals, those not yet taken up first. */
export function useEthicsReferrals(): HuvelaQuery<readonly EthicsReferralRow[]> {
  return useHuvelaQuery<{ items: readonly EthicsReferralRow[] }, readonly EthicsReferralRow[]>(`${BASE}/ethics/referrals`, { select: response => response.items, isEmpty: listed });
}

/** One Ethics Referral, with its text. */
export function useEthicsReferral(id: MaybeRefOrGetter<string>): HuvelaQuery<EthicsReferral> {
  return useHuvelaQuery<EthicsReferral>(() => `${BASE}/ethics/referrals/${toValue(id)}`);
}

/** The record of processing operations today. */
export function useRegistry(): HuvelaQuery<Registry> {
  return useHuvelaQuery<Registry>(`${BASE}/registry`, { isEmpty: registry => registry.activities.length === 0 });
}

/** One page of the processing activities, searched and filtered; `purposeMatches` names those whose purpose, in the viewer's language, holds the search. */
export function useRegistryActivities(list: ListReadState, purposeMatches: MaybeRefOrGetter<readonly string[]>): HuvelaQuery<RegistryPage> {
  return useHuvelaList<RegistryPage>(`${BASE}/registry/activities`, list, () => {
    const matched = toValue(purposeMatches);
    return { purposeMatches: matched.length > 0 ? matched.join(',') : undefined };
  });
}

/** One page of the Legal Holds. */
export function useHolds(list: ListReadState): HuvelaQuery<ListPage<HoldRow>> {
  return useHuvelaList<ListPage<HoldRow>>(`${BASE}/holds`, list);
}

/** One page of the disposal batches. */
export function useDisposalBatches(list: ListReadState): HuvelaQuery<ListPage<DisposalBatchRow>> {
  return useHuvelaList<ListPage<DisposalBatchRow>>(`${BASE}/disposal`, list);
}

/** The filters of the data-subject requests; open and in-progress requests by default. */
export const REQUEST_FILTERS = {
  state: { kind: 'values' },
  right: { kind: 'values' },
  standing: { kind: 'values' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const REQUEST_DEFAULTS: Partial<ListFilters<typeof REQUEST_FILTERS>> = { state: ['open', 'in_progress'] };

/** The filters of the consents; those given by default. */
export const CONSENT_FILTERS = {
  state: { kind: 'values' },
  purpose: { kind: 'values' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const CONSENT_DEFAULTS: Partial<ListFilters<typeof CONSENT_FILTERS>> = { state: ['given'] };

/** The filters of the incident records; those not closed by default. */
export const INCIDENT_FILTERS = {
  state: { kind: 'values' },
  dataClass: { kind: 'values', param: 'class' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const INCIDENT_DEFAULTS: Partial<ListFilters<typeof INCIDENT_FILTERS>> = { state: ['open', 'assessed'] };

/** The filters of the Legal Holds; those in force by default. */
export const HOLD_FILTERS = {
  state: { kind: 'values' },
  legalEntityId: { kind: 'values', param: 'entity' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const HOLD_DEFAULTS: Partial<ListFilters<typeof HOLD_FILTERS>> = { state: ['in_force'] };

/** The filters of the disposal batches; those not executed by default. */
export const DISPOSAL_FILTERS = {
  state: { kind: 'values' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;
export const DISPOSAL_DEFAULTS: Partial<ListFilters<typeof DISPOSAL_FILTERS>> = { state: ['proposed', 'approved'] };

/** The filters of the record of processing operations. */
export const REGISTRY_FILTERS = {
  module: { kind: 'values' },
  dataClass: { kind: 'values', param: 'class' },
  legalBasis: { kind: 'values', param: 'basis' },
  awaiting: { kind: 'flag' },
} as const satisfies ListFilterSpec;

/** The filters of the audit trail, for `useHuvelaListState`. */
export const AUDIT_FILTERS = {
  actor: { kind: 'values', param: 'by' },
  action: { kind: 'values' },
  personId: { kind: 'value', param: 'person' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;

/** The filters of the access log. */
export const ACCESS_LOG_FILTERS = {
  actor: { kind: 'values', param: 'by' },
  dataClass: { kind: 'values', param: 'class' },
  access: { kind: 'values' },
  personId: { kind: 'value', param: 'person' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;

/** One page of the audit trail for the list's state. */
export function useAuditTrail(list: HuvelaListState<typeof AUDIT_FILTERS>): HuvelaQuery<ListPage<AuditRow>> {
  return useHuvelaList<ListPage<AuditRow>>(`${BASE}/audit`, list);
}

/** The actors and actions the audit trail's filters offer. */
export function useAuditFilters(): HuvelaQuery<{ actors: readonly LogActor[]; actions: readonly string[] }> {
  return useHuvelaQuery<{ actors: readonly LogActor[]; actions: readonly string[] }>(`${BASE}/audit/filters`);
}

/** One page of the access log, read with a reason (the read is itself logged). */
export function useAccessLog(list: HuvelaListState<typeof ACCESS_LOG_FILTERS>, reason: MaybeRefOrGetter<string>): HuvelaQuery<ListPage<AccessLogRow>> {
  return useHuvelaList<ListPage<AccessLogRow>>(`${BASE}/access-log`, list, () => ({ reason: toValue(reason) }));
}

/** The readers the access log's filter offers. */
export function useAccessLogFilters(): HuvelaQuery<{ actors: readonly LogActor[] }> {
  return useHuvelaQuery<{ actors: readonly LogActor[] }>(`${BASE}/access-log/filters`);
}

/** The verification of the whole Evidence Chain, with the instant it ran. */
export function useChainVerification(): HuvelaQuery<ChainCheck> {
  return useHuvelaQuery<ChainCheck>(`${BASE}/chain`);
}

/** The outbox deliveries given up on. */
export function useFailedDeliveries(): HuvelaQuery<readonly FailedDelivery[]> {
  return useHuvelaQuery<{ items: readonly FailedDelivery[] }, readonly FailedDelivery[]>(`${BASE}/deliveries`, { select: response => response.items, isEmpty: listed });
}

/** People whose names match the typed words, inside the viewer's population. */
export function usePersonSearch(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<{ items: readonly PersonMatch[] }, readonly PersonMatch[]>('/api/huvela/ui/people/picker', {
    query: () => ({ text: toValue(text).trim() }),
    select: response => response.items,
    isEmpty: listed,
  });
}
