/**
 * The composables of the `requirements/documents` client group: one per read and one per command
 * of its routes, so the tab, the forms and the sections never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { DocumentPolicy, PersonRequirements, Policies, Predicate, RequirementRule, RequirementRules, ReviewItem, Severity, Trigger } from './types';

const BASE = '/api/huvela/ui/people';

/** The documents a Person's relationships need, each with its state, as the viewer may see them; the viewer's own when `personId` is `null`. */
export function usePersonRequirements(personId: MaybeRefOrGetter<string | null>): HuvelaQuery<PersonRequirements> {
  return useHuvelaQuery<PersonRequirements>(() => (toValue(personId) ? `${BASE}/persons/${toValue(personId)}/requirements` : `${BASE}/me/requirements`), {
    isEmpty: data => data.relationships.every(item => item.statuses.length === 0),
  });
}

/** Every document type with the policy in force (People settings). */
export function useDocumentPolicies(): HuvelaQuery<Policies> {
  return useHuvelaQuery<Policies>(`${BASE}/document-policies`, {
    isEmpty: data => data.policies.length === 0,
  });
}

export type PolicyBody = DocumentPolicy;

export function useSaveDocumentPolicy(): HuvelaCommand<PolicyBody, unknown> {
  return useHuvelaCommand<PolicyBody, unknown>('PUT', `${BASE}/document-policies`);
}

/** The requirements in force with the Organization's switched-off ones (People settings). */
export function useRequirementRules(): HuvelaQuery<RequirementRules> {
  return useHuvelaQuery<RequirementRules>(`${BASE}/document-requirements`, {
    isEmpty: data => data.requirements.length === 0,
  });
}

export type RequirementBody
  = | {
    readonly source: 'organization';
    readonly id: string | null;
    readonly type: string;
    readonly predicates: readonly Predicate[];
    readonly trigger: Trigger;
    readonly severity: Severity;
    readonly dueDays: number;
    readonly justification: string | null;
    readonly active: boolean;
  }
  | { readonly source: 'pack'; readonly packKey: string; readonly heldOutsideReason: string | null };

export function useSaveRequirement(): HuvelaCommand<RequirementBody, RequirementRule> {
  return useHuvelaCommand<RequirementBody, RequirementRule>('POST', `${BASE}/document-requirements`);
}

/** The uploads waiting for review that the viewer may decide. */
export function useReviewQueue(): HuvelaQuery<readonly ReviewItem[]> {
  return useHuvelaQuery<{ items: readonly ReviewItem[] }, readonly ReviewItem[]>(`${BASE}/document-reviews`, {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

export interface ReviewBody {
  readonly documentId: string;
  readonly versionId: string;
  readonly decision: 'accept' | 'reject';
  readonly reason: string | null;
}

export function useReviewDocument(documentId: MaybeRefOrGetter<string>): HuvelaCommand<ReviewBody, unknown> {
  return useHuvelaCommand<ReviewBody, unknown>('POST', () => `${BASE}/document-reviews/${toValue(documentId)}`);
}

export function useRequestMissingDocuments(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<{ relationshipId: string }, { opened: number }> {
  return useHuvelaCommand<{ relationshipId: string }, { opened: number }>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/request-documents`);
}
