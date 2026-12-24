/**
 * The commands and the read of retention confirmation (ADR 0072): see `./confirmation.ts`.
 */
import { eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import { getLegalEntity } from '../structure';
import { type ConfirmationRow, type RetentionPeriodView, findConfirmation, periodView, registered } from './confirmation';
import { refuse } from './errors';
import { privacyToday, retentionConfirmationKind } from './kinds';
import { organizationMonths } from './overlay';
import { PRIVACY_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { retentionConfirmation } from './schema';

/**
 * The retention period of an activity at a Legal Entity today: the legal minimum, the pack's
 * default, the Organization's period, the period in force and whether it was confirmed. For the
 * screen where an administrator confirms it. Needs `huvela.privacy.view` (or `manage`).
 */
export const retentionPeriodOf = defineQuery('privacy.retentionPeriod', async (ctx, input: { legalEntityId: Id; activity: string }): Promise<RetentionPeriodView> => {
  requireView(ctx);
  registered(input.activity);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const on = privacyToday(ctx);
  const organization = await organizationMonths(ctx, { legalEntityId: entity.id, activity: input.activity, on });
  return periodView(entity, input.activity, on, organization, await findConfirmation(ctx, { legalEntityId: entity.id, activity: input.activity }));
});

/**
 * Records that the acting user confirmed the period now in force for an activity at a Legal Entity
 * (`huvela.privacy.manage`). Confirming again records the new period and who confirmed it; send the
 * confirmation's `version` as the expected version (0 for the first). An activity whose pack lists
 * no minimum has no period to confirm (`domain_rule_violated`, `nothing_to_confirm`).
 */
export const confirmRetention = defineCommand('privacy.confirmRetention', async (ctx, input: { legalEntityId: Id; activity: string }): Promise<RetentionPeriodView> => {
  requirePermission(ctx, PRIVACY_MANAGE);
  registered(input.activity);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const on = privacyToday(ctx);
  const organization = await organizationMonths(ctx, { legalEntityId: entity.id, activity: input.activity, on });
  const before = periodView(entity, input.activity, on, organization, null);
  if (before.months === null) throw refuse('domain_rule_violated', 'nothing_to_confirm');
  const existing = await findConfirmation(ctx, { legalEntityId: entity.id, activity: input.activity }, { lock: true });
  ctx.expectVersion(existing?.version ?? 0);
  const values = { months: before.months, confirmedAt: ctx.clock.now(), confirmedBy: actorId(ctx) };
  let row: ConfirmationRow;
  if (existing) {
    [row] = await ctx.tx.update(retentionConfirmation)
      .set({ ...values, version: sql`${retentionConfirmation.version} + 1` })
      .where(eq(retentionConfirmation.id, existing.id))
      .returning() as [ConfirmationRow];
  }
  else {
    [row] = await ctx.tx.insert(retentionConfirmation)
      .values({ organizationId: ctx.organization.id, legalEntityId: entity.id, activity: input.activity, ...values })
      .returning() as [ConfirmationRow];
  }
  await recordAuditEvent(ctx, {
    action: 'privacy.retention.confirmed',
    subject: { kind: retentionConfirmationKind, id: row.id, legalEntityId: entity.id },
    changes: [{ table: retentionConfirmation, id: row.id, fields: [{ column: retentionConfirmation.months, ...(existing ? { from: existing.months } : {}), to: before.months }] }],
  });
  return periodView(entity, input.activity, on, organization, row);
});
