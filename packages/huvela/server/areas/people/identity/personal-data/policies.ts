/**
 * The change policy of each field group: the defaults of `FIELD_GROUP_RULES`, moved by the
 * Organization within the bounds of the Country Packs of its Legal Entities, and for one Person
 * within the bounds of the packs of their relationships (the strictest wins). Kept in the `people`
 * area's settings store under `identity-personal-data.policies`; only `setFieldGroupPolicy` checks
 * the pack bounds, and a stored choice outside them is ignored where it is read.
 */
import { z } from 'zod';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { listLegalEntities } from '../../../../kernel/structure';
import { definePeopleSetting } from '../persons/ports';
import { peopleSettings, settingValue, storeSetting } from '../persons/settings';
import { personToday } from '../persons/kinds';
import {
  type EffectivePolicy, FIELD_GROUPS, FIELD_GROUP_RULES, type FieldGroup, POLICIES, type Policy, type PolicyBound, effectivePolicy, refusalOfChoice,
} from './domain/policy';
import { refuse } from './errors';
import { boundsOfCountries } from './serving';

/** The Organization's choices, by field group; a group left out keeps its default. */
export const policiesSetting = definePeopleSetting<Partial<Record<FieldGroup, Policy>>>({
  id: 'identity-personal-data.policies',
  labelKey: 'huvela.people.identity_personal_data.settings.policies',
  schema: z.partialRecord(z.enum(FIELD_GROUPS), z.enum(POLICIES)),
  defaultValue: {},
});

/** The policy that applies to a field group of a Person served under `bounds`. */
export async function policyOf(ctx: OperationContext, group: FieldGroup, bounds: readonly PolicyBound[]): Promise<EffectivePolicy> {
  const chosen = (await settingValue(ctx, policiesSetting))[group] ?? null;
  return effectivePolicy(group, { chosen, bounds });
}

export interface FieldGroupPolicyView extends EffectivePolicy {
  readonly group: FieldGroup;
  readonly dataClass: 'directory' | 'personal_identity';
  readonly defaultPolicy: Policy;
  /** The Organization's choice, `null` at the default. */
  readonly chosen: Policy | null;
}

export interface FieldGroupPoliciesView {
  readonly groups: readonly FieldGroupPolicyView[];
  /** The settings key's version, for `If-Match` (0 at the defaults). */
  readonly version: number;
}

async function organizationBounds(ctx: OperationContext): Promise<PolicyBound[]> {
  const entities = await listLegalEntities(ctx, { includeInactive: false });
  return boundsOfCountries(entities.map(entity => entity.country), personToday(ctx));
}

/** Every field group with its default, the Organization's choice, the policies the packs allow and the policy in force. */
export const fieldGroupPolicies = defineQuery('people.fieldGroupPolicies', async (ctx, _input: Record<string, never>): Promise<FieldGroupPoliciesView> => {
  const bounds = await organizationBounds(ctx);
  const chosen = await settingValue(ctx, policiesSetting);
  const version = (await peopleSettings(ctx, {})).find(item => item.key === policiesSetting.id)?.version ?? 0;
  return {
    groups: FIELD_GROUPS.map(group => ({
      group,
      dataClass: FIELD_GROUP_RULES[group].dataClass,
      defaultPolicy: FIELD_GROUP_RULES[group].defaultPolicy,
      chosen: chosen[group] ?? null,
      ...effectivePolicy(group, { chosen: chosen[group] ?? null, bounds }),
    })),
    version,
  };
});

/**
 * Moves a field group to a policy (or back to its default with `null`), within the bounds every
 * pack of the Organization's Legal Entities sets. Needs `huvela.people.configure`; send the version
 * read.
 */
export const setFieldGroupPolicy = defineCommand('people.setFieldGroupPolicy', async (ctx, input: { group: FieldGroup; policy: Policy | null }): Promise<FieldGroupPoliciesView> => {
  if (!ctx.can('huvela.people.configure')) throw new HuvelaError('no_permission', { params: { permission: 'huvela.people.configure' } });
  if (!(FIELD_GROUPS as readonly string[]).includes(input.group)) throw refuse('invalid_input', 'unknown_group', ['group']);
  if (input.policy !== null && refusalOfChoice(input.group, input.policy, await organizationBounds(ctx))) {
    throw refuse('domain_rule_violated', 'outside_pack_bounds', ['policy']);
  }
  const version = (await peopleSettings(ctx, {})).find(item => item.key === policiesSetting.id)?.version ?? 0;
  ctx.expectVersion(version);
  const atDefault = input.policy === null || input.policy === FIELD_GROUP_RULES[input.group].defaultPolicy;
  const others = Object.entries(await settingValue(ctx, policiesSetting)).filter(([group]) => group !== input.group);
  const next = Object.fromEntries(atDefault ? others : [...others, [input.group, input.policy]]) as Partial<Record<FieldGroup, Policy>>;
  await storeSetting(ctx, policiesSetting, next);
  return fieldGroupPolicies(ctx, {});
});
