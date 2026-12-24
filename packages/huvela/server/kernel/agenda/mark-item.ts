/**
 * Marking an item done or waived (ADR 0033). The command reads the item again on its due day, so the
 * agenda marks only an item a source (or the Organization) answers now, and refuses an item of an
 * authoritative source: its completion is the owner's, and the agenda cannot mark a filing accepted.
 */
import { defineCommand } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import { notFound, refuse } from './kinds';
import { type MarkInput, type MarkView, recordMark } from './marks';
import { gather } from './read';

export interface MarkItemInput extends MarkInput {
  readonly legalEntityId: Id;
  readonly family: string;
  readonly key: string;
  /** The item's due day as the reader saw it: the item is looked up on that day. */
  readonly due: LocalDate;
}

/**
 * Marks an item done (with evidence or a note) or waived (with a reason). Refuses an item no source
 * answers on that day (`not_found`), an item of an authoritative source (`owner_completes`) and an
 * item already marked (`already_marked`). Audit action `agenda.mark.recorded`.
 */
export const markItem = defineCommand('agenda.markItem', async (ctx, input: MarkItemInput): Promise<MarkView> => {
  const gathered = await gather(ctx, { from: input.due, to: input.due, legalEntityIds: [input.legalEntityId], families: [input.family] });
  const found = gathered.items.find(entry => entry.item.key === input.key && entry.item.family === input.family);
  if (!found) throw notFound('agenda_item');
  if (found.authoritative) throw refuse('domain_rule_violated', 'owner_completes');
  if (found.item.subject?.personId) throw refuse('domain_rule_violated', 'owner_completes');
  return recordMark(ctx, {
    family: found.item.family,
    key: found.item.key,
    sourceCode: found.sourceCode,
    legalEntityId: found.item.legalEntityId,
    due: found.item.due,
  }, { completion: input.completion, evidence: input.evidence ?? null, note: input.note ?? null });
});
