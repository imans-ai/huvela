import { and, desc, eq } from 'drizzle-orm';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { acceptAtKiosk, acceptanceStatus, kioskAcceptanceToShow } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { type KioskCredentials, kioskWorker, withoutReplay } from './kiosk';
import { timeclockKioskStatement } from './schema';

/** Idempotent projection of issued acknowledgement references. Never store the statement here. */
export async function offerKioskStatement(ctx: CommandContext, input: { sheetId: Id; sheetKind: string; relationshipId: Id; requestId: Id; issuedAt: Instant }): Promise<void> {
  const [row] = await ctx.tx.insert(timeclockKioskStatement).values({
    organizationId: ctx.organization.id, sheetId: input.sheetId, relationshipId: input.relationshipId, requestId: input.requestId, issuedAt: input.issuedAt,
  }).onConflictDoNothing().returning();
  if (row) await recordAuditEvent(ctx, {
    action: 'timeclock.kiosk.statement_offered', subject: { kind: input.sheetKind, id: input.sheetId },
    changes: [{ table: timeclockKioskStatement, id: row.id, fields: [timeclockKioskStatement.requestId] }],
  });
}

type Worker = Extract<Awaited<ReturnType<typeof kioskWorker>>, { outcome: 'identified' }>;

async function pendingStatement(ctx: CommandContext, worker: Worker, requestId?: Id) {
  const offers = await ctx.tx.select().from(timeclockKioskStatement).where(and(
    eq(timeclockKioskStatement.organizationId, ctx.organization.id), eq(timeclockKioskStatement.relationshipId, worker.relationshipId),
    requestId === undefined ? undefined : eq(timeclockKioskStatement.requestId, requestId),
  )).orderBy(desc(timeclockKioskStatement.issuedAt), desc(timeclockKioskStatement.id));
  for (const offer of offers) {
    try {
      const status = await acceptanceStatus(ctx, { requestId: offer.requestId });
      if (status.state === 'pending' && status.level === 'acknowledgement') return offer;
    }
    catch (error) {
      if (!HuvelaError.is(error, 'not_found')) throw error;
    }
  }
  return null;
}

export const kioskStatement = withoutReplay(defineCommand('timeclock.kioskStatement', async (ctx, input: KioskCredentials & { locale?: string | null }) => {
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const offer = await pendingStatement(ctx, worker);
  if (!offer) return { outcome: 'identified' as const, statement: null };
  const result = await kioskAcceptanceToShow(ctx, { code: input.code, pin: input.pin, locale: input.locale ?? null, requestId: offer.requestId });
  if (result.outcome === 'refused') return result;
  await writeAccessLog(ctx, {
    allowedBy: { rule: 'timeclock.kiosk_pin' }, access: 'read', dataClasses: ['time'],
    subjects: { kind: 'acceptance_request', ids: [offer.requestId], personIds: [worker.personId] },
  });
  return { outcome: 'identified' as const, statement: result.shown };
}));

export const acknowledgeKioskStatement = withoutReplay(defineCommand('timeclock.acknowledgeKioskStatement', async (ctx, input: KioskCredentials & {
  requestId: Id; version: number; contentHash: string; confirmed: boolean; locale?: string | null;
}) => {
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const offer = await pendingStatement(ctx, worker, input.requestId);
  if (!offer) throw new HuvelaError('not_found', { params: { subject: 'acceptance_request' } });
  return acceptAtKiosk(ctx, input, { expectedVersion: input.version });
}));
