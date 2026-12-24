/**
 * The Organization's word list: an automatic safeguard without AI. A post or a comment whose plain
 * text contains an entry, as a whole word or phrase after lower-casing and stripping accents, is
 * held for review before it appears; nothing is refused or rewritten.
 *
 * - `wordList(ctx, {})` and `saveWordList(ctx, { terms })`, under `huvela.intranet.configure`.
 * - `wordListHolds(ctx, text)`: whether a text would be held.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { WORD_LIST_MAX, WORD_MAX, normaliseText, wordListMatches } from './domain/model';
import { noPermission, refuse } from './errors';
import { INTRANET_CONFIGURE, wordListKind } from './kinds';
import { intranetWordListEntry } from './schema';

/** The audit subject of the Organization's one word list (the Organization's id is not a UUID). */
const WORD_LIST_ID = Id.parse('6f1e2a3b-0962-4c0d-9a1e-000000000001');

export interface WordListView {
  readonly terms: readonly string[];
}

async function termsOf(ctx: OperationContext): Promise<string[]> {
  const rows = await ctx.tx.select({ term: intranetWordListEntry.term }).from(intranetWordListEntry)
    .where(eq(intranetWordListEntry.organizationId, ctx.organization.id));
  return rows.map(row => row.term).sort((a, b) => a.localeCompare(b));
}

/** Whether a plain text contains an entry of the word list. */
export async function wordListHolds(ctx: OperationContext, text: string): Promise<boolean> {
  return wordListMatches(text, await termsOf(ctx)).length > 0;
}

export const wordList = defineQuery('intranet.wordList', async (ctx, _input: Record<string, never>): Promise<WordListView> => {
  if (!ctx.can(INTRANET_CONFIGURE)) throw noPermission(INTRANET_CONFIGURE);
  return { terms: await termsOf(ctx) };
});

/** Replaces the word list; entries are stored normalised, once each. */
export const saveWordList = defineCommand('intranet.saveWordList', async (ctx, input: { terms: readonly string[] }): Promise<WordListView> => {
  if (!ctx.can(INTRANET_CONFIGURE)) throw noPermission(INTRANET_CONFIGURE);
  if (input.terms.length > WORD_LIST_MAX) throw refuse('invalid_input', 'word_list_too_long', ['terms'], { max: WORD_LIST_MAX });
  const wanted: string[] = [];
  input.terms.forEach((raw, index) => {
    const term = normaliseText(raw);
    if (term === '') return;
    if (term.length > WORD_MAX) throw refuse('invalid_input', 'word_too_long', ['terms', String(index)], { max: WORD_MAX });
    if (!wanted.includes(term)) wanted.push(term);
  });
  const current = await termsOf(ctx);
  const removed = current.filter(term => !wanted.includes(term));
  const added = wanted.filter(term => !current.includes(term));
  if (removed.length > 0) {
    await ctx.tx.delete(intranetWordListEntry)
      .where(and(eq(intranetWordListEntry.organizationId, ctx.organization.id), inArray(intranetWordListEntry.term, removed)));
  }
  const inserted = added.length > 0
    ? await ctx.tx.insert(intranetWordListEntry).values(added.map(term => ({ organizationId: ctx.organization.id, term }))).returning({ id: intranetWordListEntry.id })
    : [];
  // The audit event names the new entries and counts the change; the words themselves stay out of it.
  await recordAuditEvent(ctx, {
    action: 'intranet.word_list.changed',
    subject: { kind: wordListKind, id: WORD_LIST_ID },
    reason: `+${added.length} -${removed.length}`,
    changes: inserted.map(row => ({ table: intranetWordListEntry, id: row.id, fields: [intranetWordListEntry.term] })),
  });
  return { terms: await termsOf(ctx) };
});
