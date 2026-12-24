import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { personKind } from '../../people';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { openChecklist, openChecklistExists } from '../../../kernel/tasks';
import { COMMUNICATOR_PROFILE, intranetToday } from '../publications/kinds';
import { type Item, itemWhere, libraryItemKind, stewardOf } from './access';
import { intranetLibraryItem } from './schema';

export const libraryReviewWork = defineWorkKind('intranet.libraryReviewBy', z.object({ id: Id.schema, date: LocalDate.schema }));
export const libraryLeaverWork = defineWorkKind('intranet.libraryLeaver', z.object({ personId: Id.schema }));

async function stewardshipTask(ctx: CommandContext, row: Item, task: 'review' | 'reassign', personId: Id | null) {
  const subject = { kind: libraryItemKind, id: row.id, legalEntityId: row.legalEntityId };
  const key = `intranet.library_${task}`;
  if (await openChecklistExists(ctx, { templateKey: key, subject })) return;
  const owner = { kind: 'profile_holders', profile: COMMUNICATOR_PROFILE } as const;
  const title = task === 'review' ? 'Review Library Item' : 'Reassign Library Item';
  const titleKey = `huvela.intranetLibrary.tasks.${task}`;
  await openChecklist(ctx, {
    subject, origin: { area: 'intranet', ref: row.id }, anchors: { requested: intranetToday(ctx) },
    definition: {
      key, name: title, nameKey: titleKey, fallback: owner,
      items: [{ key: task, title, titleKey, owner: personId ? { kind: 'person', personId } : owner, evidence: { kind: 'confirmation' } }],
    },
  });
}

export async function checkLibraryReview(ctx: CommandContext, { id, date }: { id: Id; date: LocalDate }) {
  const [row] = await ctx.tx.select().from(intranetLibraryItem).where(itemWhere(ctx, id)).for('update');
  const on = intranetToday(ctx);
  if (row?.state !== 'published' || row.reviewBy !== date || date > on) return;
  const steward = await stewardOf(ctx, row, on);
  await stewardshipTask(ctx, row, steward ? 'review' : 'reassign', steward);
}

export async function planLibraryReview(ctx: CommandContext, row: Item) {
  const date = row.reviewBy;
  if (row.state !== 'published' || !date) return;
  if (date <= intranetToday(ctx)) await checkLibraryReview(ctx, { id: row.id, date });
  else await schedule(ctx, libraryReviewWork, { subject: { kind: libraryItemKind, id: row.id }, key: `review:${row.id}:${date}`, due: Instant.startOfDay(date, TimeZone.utc), payload: { id: row.id, date } });
}

/** Remove only personal stewardship, not the Organization's content (LGPD §3.1). */
export async function detachLibrarySteward(ctx: CommandContext, personId: Id, legalEntityId?: Id) {
  const rows = await ctx.tx.select().from(intranetLibraryItem).where(and(
    eq(intranetLibraryItem.organizationId, ctx.organization.id), eq(intranetLibraryItem.stewardPersonId, personId),
    legalEntityId ? eq(intranetLibraryItem.legalEntityId, legalEntityId) : undefined,
  )).orderBy(intranetLibraryItem.id).for('update');
  for (const row of rows) {
    await ctx.tx.update(intranetLibraryItem).set({ stewardPersonId: null, version: row.version + 1 }).where(itemWhere(ctx, row.id));
    await recordAuditEvent(ctx, { action: 'intranet.library_item.steward_detached', subject: { kind: libraryItemKind, id: row.id, legalEntityId: row.legalEntityId }, changes: [
      { table: intranetLibraryItem, id: row.id, fields: [intranetLibraryItem.stewardPersonId] },
    ] });
    if (row.state !== 'archived') await stewardshipTask(ctx, row, 'reassign', null);
  }
}

export async function reconcileLibraryLeaver(ctx: CommandContext, personId: Id) {
  const on = intranetToday(ctx);
  if ((await relationshipFacts(ctx, { on, personIds: [personId] })).length) return;
  await detachLibrarySteward(ctx, personId);
  // Unit stewardship follows the current Unit Head instead of storing their Person id.
  const units = await ctx.tx.select().from(intranetLibraryItem).where(and(eq(intranetLibraryItem.organizationId, ctx.organization.id), ne(intranetLibraryItem.state, 'archived'))).orderBy(intranetLibraryItem.id);
  for (const row of units) {
    if (row.stewardUnitId && !await stewardOf(ctx, row, on)) await stewardshipTask(ctx, row, 'reassign', null);
  }
}

export async function onLibraryPersonChanged(ctx: CommandContext, { personId, effectiveDate }: { personId: Id; effectiveDate: LocalDate }) {
  if (effectiveDate <= intranetToday(ctx)) await reconcileLibraryLeaver(ctx, personId);
  else await schedule(ctx, libraryLeaverWork, { subject: { kind: personKind, id: personId }, key: `library-leaver:${personId}:${effectiveDate}`, due: Instant.startOfDay(effectiveDate, TimeZone.utc), payload: { personId } });
}
