import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { intranetModerationCase } from './schema';

/** Keyed by Document so a file kept in a later revision cannot escape its case. */
export async function attachmentStates(ctx: OperationContext, documentIds: readonly Id[]) {
  if (documentIds.length === 0) return new Map<Id, typeof intranetModerationCase.$inferSelect['attachmentModeration']>();
  const rows = await ctx.tx.select({ id: intranetModerationCase.targetId, state: intranetModerationCase.attachmentModeration })
    .from(intranetModerationCase).where(and(
      eq(intranetModerationCase.organizationId, ctx.organization.id),
      eq(intranetModerationCase.targetKind, 'attachment'),
      inArray(intranetModerationCase.targetId, [...new Set(documentIds)]),
    ));
  return new Map(rows.map(row => [row.id, row.state]));
}

export const attachmentIsClear = (state: string | null | undefined): boolean => !state || state === 'clear';
