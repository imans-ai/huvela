/**
 * The confirmation of recruiting's retention periods (ADR 0072): the pack proposes a default period
 * for each recruiting processing activity, and until someone confirms the period in force at a
 * Legal Entity every disposal relying on the default carries the validation flag. The settings
 * screen lists the periods of every activity the area declares and confirms them in one step. The
 * arithmetic, the pack's minima and defaults and the confirmation record are the `privacy`
 * kernel's, whose Permissions (`huvela.privacy.view`, `huvela.privacy.manage`) it also checks.
 */
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RetentionPeriodView, confirmRetention, declarations, retentionPeriodOf } from '../../../kernel/privacy';
import { groupErrors } from './errors';
import { RECRUITING_CONFIGURE } from './kinds';

const { refuse, noPermission } = groupErrors('configuration');

/** The processing activities the `recruiting` area declares, in declaration order. */
function recruitingActivities(): string[] {
  return declarations().filter(entry => entry.module === 'recruiting').map(entry => entry.declaration.activity);
}

async function periodsOf(ctx: OperationContext, legalEntityId: Id): Promise<RetentionPeriodView[]> {
  const out: RetentionPeriodView[] = [];
  for (const activity of recruitingActivities()) out.push(await retentionPeriodOf(ctx, { legalEntityId, activity }));
  return out;
}

/** The retention period of every recruiting activity at a Legal Entity, and whether it was confirmed. */
export const retentionPeriods = defineQuery('recruiting.retentionPeriods', async (ctx, input: { legalEntityId: Id }): Promise<RetentionPeriodView[]> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return periodsOf(ctx, input.legalEntityId);
});

/**
 * Confirms, at a Legal Entity, the period in force of every recruiting activity that has one, and
 * returns every activity's period. `nothing_to_confirm` when no activity has a period there.
 */
export const confirmRetentionPeriods = defineCommand('recruiting.confirmRetentionPeriods', async (ctx, input: { legalEntityId: Id }): Promise<RetentionPeriodView[]> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  let confirmed = 0;
  for (const period of await periodsOf(ctx, input.legalEntityId)) {
    if (period.months === null) continue;
    await confirmRetention(ctx, { legalEntityId: input.legalEntityId, activity: period.activity });
    confirmed += 1;
  }
  if (confirmed === 0) throw refuse('domain_rule_violated', 'nothing_to_confirm');
  return periodsOf(ctx, input.legalEntityId);
});
