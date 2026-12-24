import type { PermissionCode } from '@imans/app-kit';
import { covers } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { DataClass } from '../../../db/schema/columns';

export const COST_VIEW = 'huvela.people_cost.view';
export const BUDGET_MANAGE = 'huvela.people_budget.manage';
export const PLAN_VIEW = 'huvela.people_budget_plan.view';
export const PLAN_MANAGE = 'huvela.people_budget_plan.manage';
export const CONFIGURE = 'huvela.compensation.configure';

export async function requireScope(ctx: OperationContext, capability: PermissionCode, classes: readonly DataClass[], legalEntityId?: Id, unitId?: Id): Promise<void> {
  if (!ctx.can(capability)) throw new HuvelaError('no_permission', { params: { permission: capability } });
  const scope = { legalEntityIds: legalEntityId ? [legalEntityId] : null, unitIds: unitId ? [unitId] : null };
  if (!await covers(ctx, { capability, classes, scope })) throw new HuvelaError('no_access');
}

export function invalid(field: string): never {
  throw new HuvelaError('invalid_input', { i18nKey: 'huvela.compensation.cost.invalid', details: { issues: [{ path: [field], code: 'invalid', message: 'huvela.compensation.cost.invalid' }] } });
}

export function badState(): never {
  throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.compensation.cost.invalid_state' });
}
