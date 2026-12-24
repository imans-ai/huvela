/**
 * The pure part of the rules screens: what the routes under `/api/huvela/ui/rules/` answer (client
 * code never imports server types, ADR 0010), the policy form's state and how it becomes route
 * input, and how a parameter's value is written for people. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export type RuleValueType = 'rate' | 'integer' | 'duration' | 'boolean';
export type RuleUnit = 'fraction' | 'month' | 'week' | 'day' | 'count' | 'second' | 'none';
export type RuleValue = string | number | boolean;
export type ResolutionStatus = 'resolved' | 'needs_review' | 'conflict' | 'unsupported' | 'stale_dataset';
export type CandidateSourceKind = 'statutory' | 'collective_agreement' | 'company_policy' | 'individual_agreement';

export interface RuleParameter {
  readonly key: string;
  readonly type: RuleValueType;
  readonly unit: RuleUnit;
  readonly labelKey: string;
  readonly example: boolean;
}

export interface DatasetPin {
  readonly pack: string;
  readonly release: string;
  readonly key: string;
  readonly version: string;
  readonly hash: string;
}

export interface Candidate {
  readonly id: string;
  readonly source: CandidateSourceKind;
  readonly value: RuleValue | null;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly origin: {
    readonly labelKey: string;
    readonly label: string | null;
    readonly reference: string | null;
    readonly pin: DatasetPin | null;
    readonly recordId: string | null;
    readonly versionId: string | null;
    readonly recordedAt: string | null;
  };
}

export interface FloorCheck {
  readonly candidateId: string;
  readonly bound: 'minimum' | 'maximum';
  readonly limit: RuleValue;
  readonly passed: boolean;
  readonly reference: string;
}

/** `GET /api/huvela/ui/rules/resolution`, and the `outcome` of a policy. */
export interface Resolution {
  readonly status: ResolutionStatus;
  readonly value: RuleValue | null;
  readonly unit: RuleUnit;
  readonly parameter: RuleParameter;
  readonly winner: Candidate | null;
  readonly candidates: readonly Candidate[];
  readonly floorChecks: readonly FloorCheck[];
  readonly conflict: readonly string[];
  readonly reasonKey: string | null;
  readonly stale: { readonly key: string; readonly release: string; readonly coverageUntil: string } | null;
  readonly datasets: readonly DatasetPin[];
  readonly date: string;
  readonly asKnownAt: string | null;
  readonly legalEntityId: string;
  readonly relationshipId: string | null;
  readonly pack: { readonly code: string; readonly release: string };
}

export interface CompanyPolicyValue {
  readonly value: RuleValue | null;
  readonly note: string | null;
  readonly from: string;
  readonly to: string | null;
}

/** One item of `GET /api/huvela/ui/rules/policies`. */
export interface CompanyPolicyRow {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly country: string;
  readonly pack: string;
  readonly parameter: RuleParameter;
  readonly version: number;
  readonly on: string;
  readonly current: CompanyPolicyValue | null;
}

export interface CompanyPolicyHistoryRow extends CompanyPolicyValue {
  readonly id: string;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly recordedAt: string;
}

/** `GET /api/huvela/ui/rules/policies/[id]`, and what setting a version answers. */
export interface CompanyPolicyDetail extends CompanyPolicyRow {
  readonly history: readonly CompanyPolicyHistoryRow[];
  readonly outcome: Resolution;
}

/** `GET /api/huvela/ui/rules/policies`. */
export interface CompanyPolicies {
  readonly parameters: readonly RuleParameter[];
  readonly policies: readonly CompanyPolicyRow[];
}

// ---------------------------------------------------------------------------------------------
// Values for people

/** A fraction as a percentage, exactly, by moving the decimal point (`"0.075"` → `"7.5"`). */
export function fractionToPercent(fraction: string): string {
  return shiftDecimal(fraction, 2);
}

/** A typed percentage as a fraction (`"60"` → `"0.6"`), or `null` when it is not a number. */
export function percentToFraction(percent: string): string | null {
  const text = percent.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  return shiftDecimal(text, -2);
}

function shiftDecimal(text: string, places: number): string {
  const [whole = '0', fraction = ''] = text.split('.');
  const digits = `${whole}${fraction}`;
  const point = whole.length + places;
  const padded = point <= 0 ? `${'0'.repeat(1 - point)}${digits}` : digits.padEnd(point, '0');
  const at = Math.max(point, 1);
  const integer = padded.slice(0, at).replace(/^0+(?=\d)/, '');
  const decimals = padded.slice(at).replace(/0+$/, '');
  return decimals ? `${integer}.${decimals}` : integer;
}

/**
 * The copy key, parameters and plural count that write a value in its unit (`t(key, params, plural)`);
 * a rate is a percentage.
 */
export function valueCopy(value: RuleValue, unit: RuleUnit): { key: string; params: Record<string, string | number>; plural: number } {
  if (unit === 'fraction') return { key: 'huvela.rules.units.percent', params: { value: fractionToPercent(String(value)) }, plural: 1 };
  if (unit === 'none') return { key: value === true ? 'huvela.rules.units.yes' : 'huvela.rules.units.no', params: {}, plural: 1 };
  return { key: `huvela.rules.units.${unit}`, params: { n: Number(value) }, plural: Number(value) };
}

/** Badge colour of an outcome. */
export function statusColor(status: ResolutionStatus): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'resolved') return 'success';
  if (status === 'conflict' || status === 'stale_dataset') return 'error';
  if (status === 'needs_review') return 'warning';
  return 'neutral';
}

// ---------------------------------------------------------------------------------------------
// The policy form: every field a string (inputs bind strings); empty means "not given"

export interface PolicyState {
  legalEntityId: string;
  parameterKey: string;
  from: string;
  /** As typed: a percentage for a rate, a whole number for an integer or a duration, `true`/`false`. */
  value: string;
  withdraw: boolean;
  note: string;
  correction: boolean;
  reason: string;
}

export function policyState(policy: CompanyPolicyRow | null, today: string): PolicyState {
  const value = policy?.current?.value;
  let typed = '';
  if (value !== undefined && value !== null) typed = policy!.parameter.type === 'rate' ? fractionToPercent(String(value)) : String(value);
  return {
    legalEntityId: policy?.legalEntityId ?? '',
    parameterKey: policy?.parameter.key ?? '',
    from: today,
    value: typed,
    withdraw: false,
    note: policy?.current?.note ?? '',
    correction: false,
    reason: '',
  };
}

/** The route input of a policy form; `value` becomes the parameter's wire form. */
export function policyInput(state: PolicyState, parameter: RuleParameter | undefined) {
  const orNull = (text: string) => (text.trim() === '' ? null : text.trim());
  let value: RuleValue | null = null;
  if (!state.withdraw && parameter) {
    if (parameter.type === 'rate') value = percentToFraction(state.value) ?? state.value.trim();
    else if (parameter.type === 'boolean') value = state.value === 'true';
    else value = Number(state.value);
  }
  return {
    legalEntityId: state.legalEntityId,
    parameterKey: state.parameterKey,
    from: state.from,
    value,
    note: orNull(state.note),
    correction: state.correction,
    reason: orNull(state.reason),
  };
}

export const policySchema = z.object({
  legalEntityId: z.string().min(1, 'required'),
  parameterKey: z.string().min(1, 'required'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'required'),
  value: z.string(),
  withdraw: z.boolean(),
  note: z.string().max(500),
  correction: z.boolean(),
  reason: z.string().max(500),
}).superRefine((state, ctx) => {
  if (!state.withdraw && state.value.trim() === '') ctx.addIssue({ code: 'custom', path: ['value'], message: 'required' });
  if (state.correction && state.reason.trim() === '') ctx.addIssue({ code: 'custom', path: ['reason'], message: 'required' });
});
