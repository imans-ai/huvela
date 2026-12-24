import { matchesWords, pageOf, searchWords, type OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { displayNames } from '../people';

export type WorklistInput = { q?: string; page?: number; pageSize?: number };

export async function namedWorklist<T extends { id: Id; personId: Id; date: string | null }>(ctx: OperationContext, rows: readonly T[], input: WorklistInput) {
  const names = await displayNames(ctx, { personIds: rows.map(row => row.personId), purpose: 'everyday' });
  const words = searchWords(input.q);
  return pageOf(rows.map(({ personId, ...row }) => ({ ...row, name: names.get(personId) ?? null }))
    .filter(row => matchesWords(words, row.name))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.id.localeCompare(b.id)), input);
}
