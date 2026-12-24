/**
 * Who may change which personal data, and how. Pure.
 *
 * A **field group** is the unit a change policy applies to. Each has one Data Class and lives in one
 * storage group (the table or Timeline that holds it): the preferred name and pronouns live in the
 * profile, the legal and social names in the civil identity of `identity/persons`, and so on.
 *
 * The policy of a group is `direct` (the person changes it), `request` (the person asks, a holder
 * of the group's Data Class decides) or `hr_only` (only HR changes it). `FIELD_GROUP_RULES` sets the
 * defaults; the Organization may move a group within the bounds the Country Packs set, and a pack
 * may demand a supporting Document. With several packs (a Person employed in two countries), the
 * strictest bound wins.
 */

export const POLICIES = ['direct', 'request', 'hr_only'] as const;
export type Policy = (typeof POLICIES)[number];

export const FIELD_GROUPS = [
  'profile', 'preferred_name', 'pronouns', 'personal_phone', 'emergency_contacts',
  'address', 'names', 'marital_status', 'education', 'nationality', 'personal_email', 'immigration',
  'sex', 'birth',
] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

/** Where a field group is stored. */
export const STORAGE_GROUPS = ['profile', 'contact', 'address', 'emergency_contact', 'immigration', 'civil_identity'] as const;
export type StorageGroup = (typeof STORAGE_GROUPS)[number];

/** The classes a field group may have. */
export type GroupClass = 'directory' | 'personal_identity';

export interface FieldGroupRule {
  readonly storage: StorageGroup;
  readonly dataClass: GroupClass;
  /** The policy when the Organization has not chosen one. */
  readonly defaultPolicy: Policy;
}

/** Immigration changes by request, with its permit as evidence. */
export const FIELD_GROUP_RULES: Readonly<Record<FieldGroup, FieldGroupRule>> = {
  profile: { storage: 'profile', dataClass: 'directory', defaultPolicy: 'direct' },
  preferred_name: { storage: 'profile', dataClass: 'directory', defaultPolicy: 'direct' },
  pronouns: { storage: 'profile', dataClass: 'directory', defaultPolicy: 'direct' },
  personal_phone: { storage: 'contact', dataClass: 'personal_identity', defaultPolicy: 'direct' },
  emergency_contacts: { storage: 'emergency_contact', dataClass: 'personal_identity', defaultPolicy: 'direct' },
  address: { storage: 'address', dataClass: 'personal_identity', defaultPolicy: 'request' },
  names: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'request' },
  marital_status: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'request' },
  education: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'request' },
  nationality: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'request' },
  personal_email: { storage: 'contact', dataClass: 'personal_identity', defaultPolicy: 'request' },
  immigration: { storage: 'immigration', dataClass: 'personal_identity', defaultPolicy: 'request' },
  sex: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'hr_only' },
  birth: { storage: 'civil_identity', dataClass: 'personal_identity', defaultPolicy: 'hr_only' },
};

export const isFieldGroup = (value: unknown): value is FieldGroup => (FIELD_GROUPS as readonly unknown[]).includes(value);

/** What one Country Pack allows for a group: the policies an Organization may choose, and whether a change needs a Document. */
export interface PolicyBound {
  readonly group: FieldGroup;
  /** Empty or absent: every policy. */
  readonly allowed?: readonly Policy[];
  readonly evidenceRequired?: boolean;
}

const STRICTNESS: Readonly<Record<Policy, number>> = { direct: 0, request: 1, hr_only: 2 };

/** The policies every pack allows for a group (the intersection), in order from the least strict. */
export function allowedPolicies(group: FieldGroup, bounds: readonly PolicyBound[]): Policy[] {
  return POLICIES.filter(policy => bounds.every(bound => bound.group !== group || !bound.allowed || bound.allowed.length === 0 || bound.allowed.includes(policy)));
}

export interface EffectivePolicy {
  readonly policy: Policy;
  readonly evidenceRequired: boolean;
  /** The policies the Organization may choose among. */
  readonly allowed: readonly Policy[];
}

/**
 * The policy that applies to a group: the Organization's choice when every pack allows it, else
 * the group's default when allowed, else the least strict policy every pack
 * allows (`hr_only` when packs disagree so much that nothing is left). A Document is required when
 * any pack requires one.
 */
export function effectivePolicy(group: FieldGroup, input: { readonly chosen?: Policy | null; readonly bounds: readonly PolicyBound[] }): EffectivePolicy {
  const allowed = allowedPolicies(group, input.bounds);
  const evidenceRequired = input.bounds.some(bound => bound.group === group && bound.evidenceRequired === true);
  const fallback = FIELD_GROUP_RULES[group].defaultPolicy;
  const policy = input.chosen && allowed.includes(input.chosen)
    ? input.chosen
    : allowed.includes(fallback) ? fallback : allowed[0] ?? 'hr_only';
  return { policy, evidenceRequired, allowed };
}

/** Why the Organization may not choose a policy for a group, or `null` when it may. */
export function refusalOfChoice(group: FieldGroup, policy: Policy, bounds: readonly PolicyBound[]): 'outside_pack_bounds' | null {
  return allowedPolicies(group, bounds).includes(policy) ? null : 'outside_pack_bounds';
}

/** The stricter of two policies. */
export const stricter = (a: Policy, b: Policy): Policy => (STRICTNESS[a] >= STRICTNESS[b] ? a : b);

/**
 * What happens to a change: the person themself applies a `direct` group, asks for a `request`
 * group and is refused an `hr_only` one; anyone else (HR, under a Grant) applies it, with a reason.
 */
export function routeOfChange(input: { readonly policy: Policy; readonly self: boolean }): 'apply' | 'request' | 'refuse' {
  if (!input.self) return 'apply';
  switch (input.policy) {
    case 'direct':
      return 'apply';
    case 'request':
      return 'request';
    case 'hr_only':
      return 'refuse';
  }
}
