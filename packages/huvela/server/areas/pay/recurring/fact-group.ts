/**
 * The fact group `pay.recurring` (ADR 0051): the contractual Recurring Pay Elements of a
 * relationship (function allowance, hazard and danger premiums, seniority, fixed contractual
 * allowances), registered with the `people` area's registry from the group's composition file, so
 * that `hire`, `pay_change` and `job_change` may carry it.
 *
 * - Its value is the whole set of contractual elements after the Movement (absolute, never a
 *   delta): `{ elements: [{ elementId, terms }] }`. A proposal without `elements` keeps the set in
 *   force (the forms that send every step send `{}`); `elements: []` ends every one.
 * - `validate`: each element exists, is not archived, recurs and is changed by Movements (its
 *   channel is `movement`, so it is an earning), appears once, and its terms are of a Calculation
 *   Kind it allows.
 * - `apply`: compares the set with the one in force on the effective date and writes, with the
 *   Movement as origin, a row for every element that starts, changes or ends (`{ rowIds }`).
 *   `correct` writes those rows as Corrections; `cancel` withdraws a change not yet in force.
 * - `read`: the set in force on a date; the reading names the latest row written for the
 *   relationship's contractual elements, so a Movement based on an older set is stale.
 * - `preview`: before and after per element, by its code.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { Origin, TimelineReading } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { ensureSubject } from '../base/subjects';
import { elementsForPayroll } from '../elements';
import { type ContractualElement, type InForceElement, type RecurringTerms, planWrites, shapeTerms, termsText } from './domain/recurring';
import { recurringChanged } from './events';
import { RECURRING_GROUP } from './kinds';
import { type ElementRecord, elementRecords, rowOf, termsInForce, termsOf } from './lines';
import { payRecurringElement, payRecurringTerms } from './schema';
import { recurringTermsTimeline } from './timelines';

/** One element of the set, with what the preview and the history name it by. */
export interface RecurringFactElement extends ContractualElement {
  readonly code: string;
}

/** The fact as a Movement carries it and as it is read. */
export interface RecurringFact {
  readonly elements: readonly RecurringFactElement[];
}

/** What the registry tells the group about the relationship (a structural subset of the people area's context). */
export interface RecurringContext {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly effectiveDate: LocalDate;
}

interface FactIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

const KEY = 'huvela.pay.recurring.errors';

/** The contractual elements in force for many relationships on a date, with the latest row of each relationship's set. */
async function inForceSets(ctx: OperationContext, relationshipIds: readonly Id[], date: LocalDate, asKnownAt?: Instant): Promise<ReadonlyMap<Id, { readonly elements: readonly (InForceElement & { code: string })[]; readonly latest: { id: Id; recordedAt: Instant; recordedBy: string; from: LocalDate } | null }>> {
  const records = await elementRecords(ctx, relationshipIds, 'movement');
  const all = [...records.values()].flat();
  const out = new Map<Id, { elements: (InForceElement & { code: string })[]; latest: { id: Id; recordedAt: Instant; recordedBy: string; from: LocalDate } | null }>();
  if (all.length === 0) return out;
  const codes = new Map<Id, string>();
  for (const legalEntityId of new Set(all.map(record => record.legalEntityId))) {
    const found = await elementsForPayroll(ctx, { legalEntityId, elementIds: [...new Set(all.filter(record => record.legalEntityId === legalEntityId).map(record => record.elementId))], date });
    for (const [id, view] of found.elements) codes.set(id, view.code);
  }
  const readings = asKnownAt
    ? await recurringTermsTimeline.atMany(ctx, { subjectIds: all.map(record => record.id), date, asKnownAt })
    : await termsInForce(ctx, all.map(record => record.id), date);
  const rows = await ctx.tx.select({ id: payRecurringTerms.id, subjectId: payRecurringTerms.subjectId, recordedAt: payRecurringTerms.recordedAt, recordedBy: payRecurringTerms.recordedBy, validFrom: payRecurringTerms.validFrom })
    .from(payRecurringTerms)
    .where(and(eq(payRecurringTerms.organizationId, ctx.organization.id), inArray(payRecurringTerms.subjectId, all.map(record => record.id)), isNull(payRecurringTerms.supersededAt)));
  const relationshipOf = new Map(all.map(record => [record.id, record.relationshipId]));
  for (const record of all) {
    const set = out.get(record.relationshipId) ?? { elements: [], latest: null };
    const reading = readings.get(record.id) as TimelineReading<{ active: boolean } & Parameters<typeof termsOf>[0]> | undefined;
    if (reading?.state === 'known' && reading.value.active) {
      set.elements.push({ recurringId: record.id, elementId: record.elementId, terms: termsOf(reading.value), code: codes.get(record.elementId) ?? '' });
    }
    out.set(record.relationshipId, set);
  }
  for (const row of rows) {
    const relationshipId = relationshipOf.get(row.subjectId);
    if (!relationshipId) continue;
    const set = out.get(relationshipId)!;
    if (!set.latest || row.recordedAt > set.latest.recordedAt || (row.recordedAt === set.latest.recordedAt && row.id > set.latest.id)) {
      set.latest = { id: row.id, recordedAt: row.recordedAt, recordedBy: row.recordedBy, from: row.validFrom };
    }
  }
  return out;
}

/** The readings of many relationships on a date: `unknown` for one with no contractual element ever. */
export async function readRecurring(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TimelineReading<RecurringFact>>> {
  const date = LocalDate.parse(input.date);
  const sets = await inForceSets(ctx, input.relationshipIds, date, input.asKnownAt);
  const out = new Map<Id, TimelineReading<RecurringFact>>();
  for (const relationshipId of input.relationshipIds) {
    const set = sets.get(relationshipId);
    if (!set?.latest) {
      out.set(relationshipId, { state: 'unknown', timeline: recurringTermsTimeline.name, subjectId: relationshipId, knownFrom: null });
      continue;
    }
    out.set(relationshipId, {
      state: 'known',
      timeline: recurringTermsTimeline.name,
      subjectId: relationshipId,
      id: set.latest.id,
      from: set.latest.from,
      to: null,
      value: { elements: set.elements.map(item => ({ elementId: item.elementId, code: item.code, terms: item.terms })) },
      kind: 'change',
      reason: null,
      origin: null,
      recordedAt: set.latest.recordedAt,
      recordedBy: set.latest.recordedBy,
    });
  }
  return out;
}

/** Validates and shapes a proposed set for a relationship on a date. */
export async function validateRecurring(ctx: OperationContext, input: { before: RecurringFact | null; proposed: unknown; context: RecurringContext }): Promise<{ value: RecurringFact; issues: FactIssue[] }> {
  const raw = input.proposed && typeof input.proposed === 'object' ? input.proposed as { elements?: unknown } : {};
  if (raw.elements === undefined) return { value: { elements: input.before?.elements ?? [] }, issues: [] };
  if (!Array.isArray(raw.elements)) return { value: { elements: [] }, issues: [{ field: ['elements'], labelKey: `${KEY}.elements` }] };
  const ids = raw.elements.map(item => (item && typeof item === 'object' ? (item as { elementId?: unknown }).elementId : null)).filter((id): id is Id => typeof id === 'string' && id !== '');
  const found = (await elementsForPayroll(ctx, { legalEntityId: input.context.legalEntityId, elementIds: ids, date: input.context.effectiveDate })).elements;
  const issues: FactIssue[] = [];
  const elements: RecurringFactElement[] = [];
  const seen = new Set<string>();
  raw.elements.forEach((item, index) => {
    const entry = item && typeof item === 'object' ? item as { elementId?: unknown; terms?: unknown } : {};
    const element = typeof entry.elementId === 'string' ? found.get(entry.elementId as Id) : undefined;
    const at = (field: string) => ['elements', String(index), field];
    if (!element) {
      issues.push({ field: at('elementId'), labelKey: `${KEY}.element_unknown` });
      return;
    }
    if (seen.has(element.id)) {
      issues.push({ field: at('elementId'), labelKey: `${KEY}.element_twice` });
      return;
    }
    seen.add(element.id);
    if (element.changeChannel !== 'movement') issues.push({ field: at('elementId'), labelKey: `${KEY}.command_channel` });
    else if (element.recurrence === 'one_off') issues.push({ field: at('elementId'), labelKey: `${KEY}.not_recurring` });
    else if (element.archived && !input.before?.elements.some(current => current.elementId === element.id)) issues.push({ field: at('elementId'), labelKey: `${KEY}.element_archived` });
    const shaped = shapeTerms({ proposed: entry.terms, allowed: element.calculationKinds, prefix: ['elements', String(index), 'terms'] });
    issues.push(...shaped.issues);
    if (shaped.terms) elements.push({ elementId: element.id, code: element.code, terms: shaped.terms });
  });
  return { value: { elements }, issues };
}

/** The rows a set writes from a date with its origin, as Changes or Corrections. */
async function writeSet(ctx: CommandContext, input: { relationshipId: Id; value: RecurringFact; from: LocalDate; movementId: Id; mode: 'change' | 'correction'; reason?: string | null }): Promise<{ readonly rowIds: readonly Id[] }> {
  const from = LocalDate.parse(input.from);
  const subject = await ensureSubject(ctx, input.relationshipId, from);
  const current = (await inForceSets(ctx, [input.relationshipId], from)).get(input.relationshipId)?.elements ?? [];
  const records = new Map((await elementRecords(ctx, [input.relationshipId], 'movement')).get(input.relationshipId)?.map(record => [record.elementId, record]) ?? []);
  const plan = planWrites(input.value.elements, current);
  const origin: Origin = { movementId: input.movementId };
  const rowIds: Id[] = [];
  const write = async (recurringId: Id, terms: RecurringTerms, active: boolean) => {
    const value = rowOf(terms, active);
    const entry = input.mode === 'correction'
      ? await recurringTermsTimeline.correct(ctx, { subjectId: recurringId, from, value, reason: input.reason ?? '', origin })
      : await recurringTermsTimeline.change(ctx, { subjectId: recurringId, from, value, origin, ...(input.reason ? { reason: input.reason } : {}) });
    rowIds.push(entry.id);
  };
  const tell = (recurringId: Id, elementId: Id, change: 'started' | 'changed' | 'ended') => publish(ctx, recurringChanged, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    data: { recurringId, relationshipId: input.relationshipId, elementId, effectiveDate: from, change, movementId: input.movementId },
  });
  for (const item of plan.start) {
    let record: ElementRecord | undefined = records.get(item.elementId as Id);
    if (!record) {
      [record] = await ctx.tx.insert(payRecurringElement).values({
        organizationId: ctx.organization.id,
        relationshipId: subject.relationshipId,
        personId: subject.personId,
        legalEntityId: subject.legalEntityId,
        elementId: item.elementId as Id,
        channel: 'movement',
        origin: 'movement',
        recordedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`,
      }).returning();
    }
    await write(record!.id, item.terms, true);
    await tell(record!.id, record!.elementId, 'started');
  }
  for (const item of plan.change) {
    await write(item.recurringId as Id, item.terms, true);
    await tell(item.recurringId as Id, item.elementId as Id, 'changed');
  }
  for (const item of plan.end) {
    await write(item.recurringId as Id, item.terms, false);
    await tell(item.recurringId as Id, item.elementId as Id, 'ended');
  }
  return { rowIds };
}

/**
 * The demo's way to record contractual elements agreed with a hire: the set written from the
 * hire's day with the hire Movement as origin, as if the hire had carried it, after the same
 * validation. Demo only (the hires of the story are loaded by the people area's own seed).
 */
export async function recordHireElements(ctx: CommandContext, input: { relationshipId: Id; legalEntityId: Id; from: LocalDate; movementId: Id; proposed: unknown }): Promise<{ readonly rowIds: readonly Id[] }> {
  const { value, issues } = await validateRecurring(ctx, { before: null, proposed: input.proposed, context: { relationshipId: input.relationshipId, legalEntityId: input.legalEntityId, effectiveDate: input.from } });
  if (issues.length > 0) return { rowIds: [] };
  return writeSet(ctx, { relationshipId: input.relationshipId, value, from: input.from, movementId: input.movementId, mode: 'change' });
}

/** Withdraws what a Movement recorded from a date that has not taken effect yet. */
async function cancelSet(ctx: CommandContext, input: { relationshipId: Id; effectiveDate: LocalDate; reason: string }): Promise<void> {
  const records = (await elementRecords(ctx, [input.relationshipId], 'movement')).get(input.relationshipId) ?? [];
  for (const record of records) {
    const history = await recurringTermsTimeline.history(ctx, { subjectId: record.id });
    if (history.rows.some(row => LocalDate.compare(row.from, input.effectiveDate) === 0)) {
      await recurringTermsTimeline.cancelFuture(ctx, { subjectId: record.id, from: LocalDate.parse(input.effectiveDate), reason: input.reason });
    }
  }
}

/**
 * The fact group as the registry takes it. `calledFor` follows the relationship's traits: only a
 * relationship on payroll has contractual pay elements. It is never required.
 */
export const recurringGroup = {
  id: RECURRING_GROUP,
  dataClass: 'payroll_financial' as const,
  labelKey: 'huvela.pay.recurring.group',
  timeline: recurringTermsTimeline.name,
  calledFor: (traits: { readonly onPayroll: boolean }): boolean => traits.onPayroll,
  validate: (ctx: OperationContext, input: { readonly before: RecurringFact | null; readonly proposed: unknown; readonly context: RecurringContext }) => validateRecurring(ctx, input),
  apply: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: RecurringFact; readonly effectiveDate: LocalDate; readonly origin: Origin; readonly reason?: string | null }) => {
    if (!input.origin.movementId) return Promise.resolve({ rowIds: [] as readonly Id[] });
    return writeSet(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.effectiveDate, movementId: input.origin.movementId, mode: 'change', reason: input.reason ?? null });
  },
  correct: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: RecurringFact; readonly from: LocalDate; readonly reason: string; readonly movementId: Id }) =>
    writeSet(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.from, movementId: input.movementId, mode: 'correction', reason: input.reason }),
  cancel: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly effectiveDate: LocalDate; readonly reason: string }) => cancelSet(ctx, input),
  read: readRecurring,
  preview: (before: RecurringFact | null, after: RecurringFact): readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[] => {
    const codes = new Map<string, string>();
    for (const item of [...(before?.elements ?? []), ...after.elements]) codes.set(item.elementId, item.code);
    const was = new Map((before?.elements ?? []).map(item => [item.elementId, item.terms]));
    const will = new Map(after.elements.map(item => [item.elementId, item.terms]));
    return [...codes.entries()]
      .map(([elementId, code]) => ({ field: code, before: termsText(was.get(elementId) ?? null, null), after: termsText(will.get(elementId) ?? null, null) }))
      .filter(entry => entry.before !== entry.after);
  },
};
