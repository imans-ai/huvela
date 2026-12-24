import { and, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { requestKind } from './kinds';
import { type DraftRow, servicesRequestDraft as drafts } from './schema';

export const draftExpire = defineWorkKind('services.draftExpire', z.object({ id: Id.schema, revision: z.number().int() }));

export async function scheduleDraftExpiry(ctx: CommandContext, row: DraftRow) {
  await schedule(ctx, draftExpire, { subject: { kind: requestKind, id: row.id }, key: `${row.id}:${row.version}:${row.expiresAt}`,
    due: row.expiresAt, payload: { id: row.id, revision: row.version } });
}

export async function expireDrafts(ctx: CommandContext, item?: { id: Id; revision: number }) {
  const removed = await ctx.tx.delete(drafts).where(and(eq(drafts.organizationId, ctx.organization.id), lte(drafts.expiresAt, ctx.clock.now()),
    item ? and(eq(drafts.id, item.id), eq(drafts.version, item.revision)) : undefined,
  )).returning({ id: drafts.id });
  for (const { id } of removed) await recordAuditEvent(ctx, { action: 'services.draft.expired', subject: { kind: requestKind, id },
    changes: [{ table: drafts, id, fields: [drafts.expiresAt] }] });
  return removed.length;
}
