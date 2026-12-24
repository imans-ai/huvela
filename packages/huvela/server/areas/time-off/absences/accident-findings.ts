import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';

type Find = (ctx: OperationContext, input: { relationshipId: Id }) => Promise<{ reportId: Id; at: Instant }[]>;
let find: Find | undefined;

export function registerAccidentFindings(read: Find) {
  find = read;
}

export const accidentTimeAwaySuggestions = defineQuery('time-off.accidentTimeAwaySuggestions', async (ctx, input: { relationshipId: Id }) => find?.(ctx, input) ?? []);
