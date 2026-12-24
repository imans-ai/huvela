/**
 * The rules module's composables: its reads, and the policy command. Exported by the module's
 * client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { CompanyPolicies, CompanyPolicyDetail, Resolution, policyInput } from './types';

const BASE = '/api/huvela/ui/rules';

/** The Company Policies with their value today, and the Rule Parameters a new policy may set. */
export function useCompanyPolicies(): HuvelaQuery<CompanyPolicies> {
  return useHuvelaQuery<CompanyPolicies>(`${BASE}/policies`, {
    isEmpty: data => data.policies.length === 0,
  });
}

/** One Company Policy with its history and its outcome against the law. */
export function useCompanyPolicy(id: MaybeRefOrGetter<string>): HuvelaQuery<CompanyPolicyDetail> {
  return useHuvelaQuery<CompanyPolicyDetail>(() => `${BASE}/policies/${toValue(id)}`);
}

/** Where a Rule Parameter's value comes from, for an Employment Relationship on a date. */
export function useRuleResolution(input: MaybeRefOrGetter<{ parameter: string; relationshipId: string; date: string }>): HuvelaQuery<Resolution> {
  return useHuvelaQuery<Resolution>(`${BASE}/resolution`, { query: () => ({ ...toValue(input) }) });
}

/** Sets a Company Policy's value from a date; send the policy's version (0 for a new one). */
export function useSetCompanyPolicy(): HuvelaCommand<ReturnType<typeof policyInput>, CompanyPolicyDetail> {
  return useHuvelaCommand<ReturnType<typeof policyInput>, CompanyPolicyDetail>('POST', `${BASE}/policies`);
}
