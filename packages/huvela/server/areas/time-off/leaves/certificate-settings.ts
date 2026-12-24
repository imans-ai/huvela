import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { covers } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { certificateKind } from './kinds';
import { certificateReviewModes, timeOffCertificateSetting as settings } from './schema';

const CAPABILITY = 'huvela.occupational_health.configure';
export const certificateSettingsInput = z.object({ mode: z.enum(certificateReviewModes) });

async function requireConfiguration(ctx: OperationContext) {
  if (ctx.actor.kind === 'machine') return;
  if (!ctx.can(CAPABILITY)) throw new HuvelaError('no_permission');
  if (!await covers(ctx, { capability: CAPABILITY, scope: {}, classes: [] })) throw new HuvelaError('no_access');
}

async function current(ctx: OperationContext) {
  return (await ctx.tx.select().from(settings).where(eq(settings.organizationId, ctx.organization.id)))[0];
}

export async function usesClinicalReviewOnly(ctx: OperationContext) {
  return (await current(ctx))?.mode === 'health_professionals_only';
}

export const certificateReviewSettings = defineQuery('time-off.certificateReviewSettings', async (ctx, _input: Record<string, never>) => {
  await requireConfiguration(ctx);
  const row = await current(ctx);
  return { mode: row?.mode ?? 'designated_reviewers' as const, version: row?.version ?? 0 };
});

export const setCertificateReviewMode = defineCommand('time-off.setCertificateReviewMode', async (ctx, input: z.infer<typeof certificateSettingsInput>) => {
  await requireConfiguration(ctx);
  if (!certificateReviewModes.includes(input.mode)) throw new HuvelaError('invalid_input');
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`time-off.certificate:${ctx.organization.id}`}, 0))`);
  const old = await current(ctx);
  ctx.expectVersion(old?.version ?? 0);
  const values = { mode: input.mode, version: (old?.version ?? 0) + 1 };
  const [row] = await ctx.tx.insert(settings).values({ organizationId: ctx.organization.id, ...values })
    .onConflictDoUpdate({ target: settings.organizationId, set: values }).returning();
  await recordAuditEvent(ctx, { action: 'time-off.certificate_review_mode.changed', subject: { kind: certificateKind, id: row!.id },
    changes: [{ table: settings, id: row!.id, fields: [{ column: settings.mode, from: old?.mode ?? 'designated_reviewers', to: input.mode }] }] });
  return values;
});
