import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { journeysToday } from '../engine/kinds';
import { REHIRE_NOTES_READ, rehireNoteKind } from '../offboarding/kinds';
import { journeysRehireNote as notes } from '../offboarding/schema';

export const rehireExpiry = defineWorkKind('journeys.rehireNoteExpiry', z.object({ noteId: Id.schema }));

export async function scheduleRehireExpiry(ctx: CommandContext, noteId: Id, date: LocalDate): Promise<void> {
  await schedule(ctx, rehireExpiry, { subject: { kind: rehireNoteKind, id: noteId }, key: `rehire-note:${noteId}`, due: { date, timeZone: TimeZone.utc }, payload: { noteId } });
}

export async function expireRehireNote(ctx: CommandContext, { noteId }: { noteId: Id }): Promise<void> {
  const match = and(eq(notes.organizationId, ctx.organization.id), eq(notes.id, noteId));
  const [row] = await ctx.tx.select().from(notes).where(match).for('update');
  if (!row || LocalDate.compare(row.expiresOn, journeysToday(ctx)) > 0) return;
  await ctx.tx.delete(notes).where(match);
  await recordAuditEvent(ctx, {
    action: 'journeys.rehire_note.expired',
    subject: { kind: rehireNoteKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
    changes: [{ table: notes, id: noteId, fields: [notes.expiresOn] }],
  });
}

/** No category, text or note identifier leaves Journeys. */
export const readRehireAdvice = defineQuery('journeys.readRehireAdvice', async (ctx, { personId }: { personId: Id }): Promise<{ warning: 'review_advised'; expiresOn: LocalDate } | null> => {
  if (!ctx.can(REHIRE_NOTES_READ)) return null;
  const rows = await readWithAccess(ctx, {
    capability: REHIRE_NOTES_READ, subjectKind: rehireNoteKind, tables: notes, fields: { expiresOn: ['disciplinary'] },
    subject: { person: notes.personId, relationship: notes.relationshipId, legalEntity: notes.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: notes.id, expiresOn: notes.expiresOn, ...select }).from(notes).where(and(
      eq(notes.organizationId, ctx.organization.id), eq(notes.personId, personId), eq(notes.state, 'confirmed'), gt(notes.expiresOn, journeysToday(ctx)), where,
    )),
  });
  const expiresOn = rows.flatMap(row => row.expiresOn ? [row.expiresOn] : []).sort().at(-1);
  return expiresOn ? { warning: 'review_advised', expiresOn } : null;
});

export const rehireAdvice = defineQuery('journeys.rehireAdvice', async (ctx, input: { personId: Id }) => (
  (await readRehireAdvice(ctx, input))?.warning ?? 'none'
));
