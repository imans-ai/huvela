/**
 * The results of a `rater_group` collection (ADR 0171, ADR 0101):
 *
 * - `raterGroupResults` answers only once the collection has closed, so that comparing results
 *   before and after one more answer cannot isolate it. It returns the one cut the fixed rule
 *   selects (`domain/rater-group.ts`) with exact sums and counts per item, never two cuts of the
 *   same answers: the caller names every Relation of the collection, so no second call can cut
 *   them differently.
 * - Comments come back as one mixed list under handles: the random id of the stored answer, which
 *   carries no time and leads to no Person, sorted by handle, so never in admission order. They
 *   come back only when the cut is not `none`.
 * - `redactText` removes one comment by its handle on the audit kernel's disposal path (answers
 *   are immutable) and records an audit event about the collection, with the reason and nothing
 *   about the author or the text.
 *
 * The engine checks no Permission here; the opening area calls these under its own (performance:
 * `huvela.performance.moderate` for redaction).
 */
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { recordAuditEvent, underDisposal } from '../audit';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import { Id } from '../ids';
import { type RaterCut, type RaterGroup, parseRelations, raterGroupCut } from './domain/rater-group';
import { findCollection } from './collections';
import { collectionKind } from './kinds';
import { storedResponses } from './results';
import { answer, questionnaireItem, response } from './schema';
import { loadVersion } from './versions';

const MAX_REASON_LENGTH = 1000;

/** The opaque handle of one comment of a rater group: it names the comment and nobody. */
export type TextHandle = Id;

/** One comment of a rater group, under its handle. */
export interface RaterText {
  readonly handle: TextHandle;
  /** The text item's stable id in the definition. */
  readonly item: string;
  readonly text: string;
}

export interface RaterGroupResults {
  readonly collectionId: Id;
  readonly minGroupSize: number;
  /** Which cut the rule selected: one group per Relation with answers, one pooled group, or none. */
  readonly cut: RaterCut;
  readonly groups: readonly RaterGroup[];
  /** Every comment, sorted by handle; empty when the cut is `none`. */
  readonly texts: readonly RaterText[];
}

function refusal(rule: string, message: string): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: `huvela.questionnaire.errors.${rule}`, message });
}

/** A closed `rater_group` collection with one dimension (the Relation), or a refusal. */
async function closedRaterGroup(ctx: OperationContext, collectionId: Id, options: { lock?: 'update' } = {}) {
  const target = await findCollection(ctx, collectionId, options);
  if (target.protocol !== 'rater_group') throw refusal('rater_group_only', 'Only a rater group has rater group results');
  if (target.state === 'open') throw refusal('results_after_close', 'Results of an anonymous or confidential collection are released when it closes');
  const [relation] = target.dimensions;
  if (relation === undefined || target.dimensions.length !== 1) throw refusal('rater_group_one_dimension', 'A rater group is admitted by its Relation alone');
  return { target, relation };
}

/**
 * The results of a closed rater group: per item, exact sums and counts for the one cut the fixed
 * rule selects over `relations` (every Relation the collection admitted, in the order groups
 * come back), and its comments under random handles. Refused for a survey, an identified or
 * confidential collection, while it is open, and when `relations` leaves out one that answered.
 */
export const raterGroupResults = defineQuery('questionnaire.raterGroupResults', async (ctx, input: {
  collectionId: Id;
  relations: readonly string[];
}): Promise<RaterGroupResults> => {
  const relations = parseRelations(input.relations);
  const { target, relation } = await closedRaterGroup(ctx, input.collectionId);
  const version = await loadVersion(ctx, target.versionId);
  const responses = (await storedResponses(ctx, target.id)).map(({ group, answers }) => ({ relation: group[relation] ?? null, answers }));
  const { cut, groups } = raterGroupCut(version.definition, responses, relations, target.minGroupSize);
  const textItems = new Set(version.definition.items.filter(item => item.type === 'text' && !item.hidden).map(item => item.id));
  const texts = cut === 'none' ? [] : (await textsOf(ctx, target.id)).filter(entry => textItems.has(entry.item));
  return { collectionId: target.id, minGroupSize: target.minGroupSize, cut, groups, texts };
});

/** Every free-text answer of a collection under its handle, sorted by handle. */
async function textsOf(ctx: OperationContext, collectionId: Id): Promise<RaterText[]> {
  const rows = await ctx.tx.select({ handle: answer.id, item: questionnaireItem.key, text: answer.textValue })
    .from(answer)
    .innerJoin(questionnaireItem, and(eq(questionnaireItem.organizationId, answer.organizationId), eq(questionnaireItem.id, answer.itemId)))
    .innerJoin(response, and(eq(response.organizationId, answer.organizationId), eq(response.id, answer.responseId)))
    .where(and(
      eq(answer.organizationId, ctx.organization.id),
      eq(response.collectionId, collectionId),
      eq(questionnaireItem.type, 'text'),
      isNotNull(answer.textValue),
    ))
    .orderBy(asc(answer.id));
  return rows.flatMap(row => (row.text === null ? [] : [{ handle: row.handle, item: row.item, text: row.text }]));
}

/**
 * Removes one comment of a closed rater group by its handle, with the reason, so that no read
 * returns it again. The audit event is about the collection and names neither the author nor the
 * text. `not_found` for a handle that names no comment of this collection, including one already
 * redacted.
 */
export const redactText = defineCommand('questionnaire.redactText', async (ctx, input: {
  collectionId: Id;
  handle: TextHandle;
  reason: string;
}): Promise<{ readonly collectionId: Id; readonly item: string }> => {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length === 0 || reason.length > MAX_REASON_LENGTH) {
    const message = `A reason of 1 to ${MAX_REASON_LENGTH} characters`;
    throw new HuvelaError('invalid_input', { message, details: { issues: [{ path: ['reason'], message }] } });
  }
  if (!Id.is(input.handle)) throw new HuvelaError('invalid_input', { message: 'A comment handle', details: { issues: [{ path: ['handle'], message: 'A comment handle' }] } });
  const { target } = await closedRaterGroup(ctx, input.collectionId, { lock: 'update' });
  const organizationId = ctx.organization.id;
  const [found] = await ctx.tx.select({ id: answer.id, item: questionnaireItem.key })
    .from(answer)
    .innerJoin(questionnaireItem, and(eq(questionnaireItem.organizationId, answer.organizationId), eq(questionnaireItem.id, answer.itemId)))
    .innerJoin(response, and(eq(response.organizationId, answer.organizationId), eq(response.id, answer.responseId)))
    .where(and(eq(answer.organizationId, organizationId), eq(answer.id, input.handle), eq(response.collectionId, target.id), eq(questionnaireItem.type, 'text')));
  if (!found) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_text' } });
  await underDisposal(ctx, async (tx) => {
    await tx.delete(answer).where(and(eq(answer.organizationId, organizationId), eq(answer.id, found.id)));
  });
  await recordAuditEvent(ctx, { action: 'questionnaire.text.redacted', subject: { kind: collectionKind, id: target.id }, reason });
  return { collectionId: target.id, item: found.item };
});
