/**
 * The policies page: each compensation Rule Parameter with the Company Policy each Legal Entity set
 * for it, read through the `rules` kernel, which owns the values, their history and their
 * provenance. Values are edited on the Company Policies page (Settings), never here: one place sets
 * a Rule Parameter. A parameter with no value is "not set": the policy is not applied.
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RuleEntry, listCompanyPolicies } from '../../../kernel/rules';
import { listLegalEntities } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { compensationToday } from './kinds';
import { COMPENSATION_POLICIES } from './ports';

export interface PolicyCell {
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  /** In the parameter's wire form (every compensation policy is a single value); `null` when no Company Policy is in force. */
  readonly value: RuleEntry | null;
  readonly from: LocalDate | null;
  readonly note: string | null;
}

export interface PolicyRow {
  readonly key: string;
  readonly labelKey: string;
  readonly type: string;
  readonly cells: readonly PolicyCell[];
}

/** Every compensation policy parameter and its Company Policy value per Legal Entity on a date. */
export const compensationPolicies = defineQuery('compensation.policies', async (ctx, input: { on?: LocalDate | null }): Promise<{ on: LocalDate; rows: PolicyRow[] }> => {
  const on = input.on ?? compensationToday(ctx);
  const entities = (await listLegalEntities(ctx, { includeInactive: true })).filter(entity => entity.deactivatedOn === null || on < entity.deactivatedOn);
  const { policies } = await listCompanyPolicies(ctx, { on });
  return {
    on,
    rows: COMPENSATION_POLICIES.map(parameter => ({
      key: parameter.key,
      labelKey: parameter.labelKey,
      type: parameter.type,
      cells: entities.map((entity) => {
        const policy = policies.find(item => item.parameter.key === parameter.key && item.legalEntityId === entity.id);
        return {
          legalEntityId: entity.id,
          legalEntityName: entity.displayName,
          value: policy?.current?.value ?? null,
          from: policy?.current?.from ?? null,
          note: policy?.current?.note ?? null,
        };
      }),
    })),
  };
});
