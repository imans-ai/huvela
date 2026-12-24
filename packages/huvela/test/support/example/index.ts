/**
 * Example module, part 2 of 3: its entry point. In an area this is `server/areas/<area>/index.ts`:
 * named commands and queries that take the context and an input, and know nothing about HTTP.
 * Every command records its audit event; a command that records none is refused at commit.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { HuvelaError } from '../../../server/kernel/errors';
import { recordAuditEvent } from '../../../server/kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, defineSubjectKind, subjectKinds } from '../../../server/kernel/ids';
import { defineNumberSeries, nextNumber } from '../../../server/kernel/numbering';
import { exampleNote } from './schema';

export interface NoteView {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly version: number;
}

const view = ({ id, number, title, version }: typeof exampleNote.$inferSelect): NoteView => ({ id, number, title, version });

/** The subject kind of notes. A real module registers it from its composition file. */
export const noteKind = subjectKinds.register(defineSubjectKind('example_note'), 'example');

/** Note numbers restart every year: `N-2026-0001`. */
export const noteNumbers = defineNumberSeries({ code: 'example.note', scope: ['year'], format: 'N-{year}-{seq:4}' });

/** Every query filters by the context's Organization; a row of another Organization is "not found". */
async function findNote(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}) {
  const query = ctx.tx.select().from(exampleNote)
    .where(and(eq(exampleNote.organizationId, ctx.organization.id), eq(exampleNote.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'example_note' } });
  return row;
}

export const createNote = defineCommand('example.createNote', async (ctx, input: { title: string }) => {
  const number = await nextNumber(ctx, noteNumbers, { year: ctx.clock.now().slice(0, 4) });
  const [row] = await ctx.tx.insert(exampleNote)
    .values({ organizationId: ctx.organization.id, number, title: input.title })
    .returning();
  await recordAuditEvent(ctx, { action: 'example.note.created', subject: { kind: noteKind, id: row!.id } });
  return view(row!);
});

export const renameNote = defineCommand('example.renameNote', async (ctx, input: { id: Id; title: string }) => {
  const note = await findNote(ctx, input.id, { lock: true });
  ctx.expectVersion(note.version);
  const [row] = await ctx.tx.update(exampleNote)
    .set({ title: input.title, version: sql`${exampleNote.version} + 1` })
    .where(eq(exampleNote.id, note.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'example.note.renamed',
    subject: { kind: noteKind, id: note.id },
    changes: [{ table: exampleNote, id: note.id, fields: [{ column: exampleNote.title, from: note.title, to: input.title }] }],
  });
  return view(row!);
});

export const getNote = defineQuery('example.getNote', async (ctx, input: { id: Id }) => view(await findNote(ctx, input.id)));

export const listNotes = defineQuery('example.listNotes', async (ctx) => {
  const rows = await ctx.tx.select().from(exampleNote)
    .where(eq(exampleNote.organizationId, ctx.organization.id))
    .orderBy(asc(exampleNote.id));
  return rows.map(view);
});
