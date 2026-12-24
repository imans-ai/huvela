/**
 * The acceptance, template and policy composables: reads and commands over the routes under
 * `/api/huvela/ui/documents/acceptances`, `/templates` and `/policies`. Exported by the module's
 * client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type {
  AcceptanceLevel, AcceptanceRequestView, AcceptanceToShow, AudienceRef, BundleResult, BundleToShow, MergeFieldView, MyAcceptances, PersonMatch,
  PolicyStatus, PolicyView, SignerStates, TemplateDetail, TemplateView,
} from './acceptance';

const BASE = '/api/huvela/ui/documents';

/** What waits for the viewer's Acceptance and what they accepted. */
export function useMyAcceptances(): HuvelaQuery<MyAcceptances> {
  return useHuvelaQuery<MyAcceptances>(`${BASE}/acceptances/mine`, { isEmpty: mine => mine.linked && mine.pending.length === 0 && mine.accepted.length === 0 });
}

/** The text, statement and hash the acceptance dialog shows for one of the viewer's requests. */
export function useAcceptanceToShow(requestId: MaybeRefOrGetter<string>, locale: MaybeRefOrGetter<string>): HuvelaQuery<AcceptanceToShow> {
  return useHuvelaQuery<AcceptanceToShow>(() => `${BASE}/acceptances/${toValue(requestId)}`, { query: () => ({ locale: toValue(locale) }) });
}

export interface AcceptBody {
  readonly contentHash: string;
  readonly locale: string;
  readonly confirmed: boolean;
}

/** Accepts one of the viewer's requests (send the request's version). */
export function useAccept(requestId: MaybeRefOrGetter<string>): HuvelaCommand<AcceptBody, AcceptanceRequestView> {
  return useHuvelaCommand<AcceptBody, AcceptanceRequestView>('POST', () => `${BASE}/acceptances/${toValue(requestId)}/accept`);
}

/** Every text, statement and the ceremony's hash for several of the viewer's pending requests. */
export function useAcceptanceBundleToShow(requestIds: MaybeRefOrGetter<readonly string[]>, locale: MaybeRefOrGetter<string>): HuvelaQuery<BundleToShow> {
  return useHuvelaQuery<BundleToShow>(`${BASE}/acceptances/ceremony`, { query: () => ({ ids: toValue(requestIds).join(','), locale: toValue(locale) }) });
}

export interface CeremonyBody {
  readonly acceptanceIds: readonly string[];
  readonly hash: string;
  readonly locale: string;
  readonly confirmed: boolean;
}

/** Confirms several of the viewer's pending requests in one gesture, each with its own Acceptance. */
export function useAcceptBundle(): HuvelaCommand<CeremonyBody, BundleResult> {
  return useHuvelaCommand<CeremonyBody, BundleResult>('POST', `${BASE}/acceptances/ceremony`);
}

/** The Required Signers of a Document Version and where each stands. */
export function useSignerStates(versionId: MaybeRefOrGetter<string>): HuvelaQuery<SignerStates> {
  return useHuvelaQuery<SignerStates>(() => `${BASE}/versions/${toValue(versionId)}/signers`);
}

/** The Policy Documents (Settings). */
export function usePolicies(): HuvelaQuery<readonly PolicyView[]> {
  return useHuvelaQuery<readonly PolicyView[]>(`${BASE}/policies`, { isEmpty: rows => rows.length === 0 });
}

/** Who has and has not accepted the version in force of a policy. */
export function usePolicyStatus(policyId: MaybeRefOrGetter<string>): HuvelaQuery<PolicyStatus> {
  return useHuvelaQuery<PolicyStatus>(() => `${BASE}/policies/${toValue(policyId)}`);
}

/** A member given by hand: a relationship, or a Person without one. */
export interface PolicyMemberBody {
  readonly personId?: string;
  readonly relationshipId?: string;
}

export interface PolicyBody {
  readonly legalEntityId?: string;
  readonly title?: string;
  readonly level?: AcceptanceLevel;
  readonly text: string;
  readonly reason?: string;
  /** The member list of a new policy: people by hand, or an Audience version. */
  readonly members?: { readonly list: readonly PolicyMemberBody[] } | { readonly audience: AudienceRef };
}

export interface PolicyMembersBody {
  readonly members: readonly PolicyMemberBody[];
}

/** Creates a policy with its member list. */
export function useCreatePolicy(): HuvelaCommand<PolicyBody, PolicyView> {
  return useHuvelaCommand<PolicyBody, PolicyView>('POST', `${BASE}/policies`);
}

/** Publishes a new version of a policy (send the policy's version). */
export function usePublishPolicy(policyId: MaybeRefOrGetter<string>): HuvelaCommand<PolicyBody, PolicyView> {
  return useHuvelaCommand<PolicyBody, PolicyView>('POST', () => `${BASE}/policies/${toValue(policyId)}/versions`);
}

/** Adds people to a policy's member list (send the policy's version). */
export function useAddPolicyMembers(policyId: MaybeRefOrGetter<string>): HuvelaCommand<PolicyMembersBody, PolicyView> {
  return useHuvelaCommand<PolicyMembersBody, PolicyView>('POST', () => `${BASE}/policies/${toValue(policyId)}/members`);
}

/** People matching a text, for the member picker (two characters at least). */
export function useMemberCandidates(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<readonly PersonMatch[]>(`${BASE}/policies/people`, { query: () => ({ text: toValue(text) }), isEmpty: rows => rows.length === 0 });
}

/** The Document Templates (Settings). */
export function useTemplates(): HuvelaQuery<readonly TemplateView[]> {
  return useHuvelaQuery<readonly TemplateView[]>(`${BASE}/templates`, { isEmpty: rows => rows.length === 0 });
}

/** One template with every version. */
export function useTemplate(templateId: MaybeRefOrGetter<string>): HuvelaQuery<TemplateDetail> {
  return useHuvelaQuery<TemplateDetail>(() => `${BASE}/templates/${toValue(templateId)}`);
}

/** The Merge Fields a template may name. */
export function useMergeFields(): HuvelaQuery<readonly MergeFieldView[]> {
  return useHuvelaQuery<readonly MergeFieldView[]>(`${BASE}/templates/fields`);
}

export interface TemplateBody {
  readonly code?: string;
  readonly name?: string;
  readonly dataClass?: string;
  readonly title: string;
  readonly body: string;
}

/** Creates a template and publishes its first version. */
export function useCreateTemplate(): HuvelaCommand<TemplateBody, TemplateDetail> {
  return useHuvelaCommand<TemplateBody, TemplateDetail>('POST', `${BASE}/templates`);
}

/** Publishes a new version of a template (send the template's version). */
export function usePublishTemplate(templateId: MaybeRefOrGetter<string>): HuvelaCommand<TemplateBody, TemplateDetail> {
  return useHuvelaCommand<TemplateBody, TemplateDetail>('POST', () => `${BASE}/templates/${toValue(templateId)}/versions`);
}
