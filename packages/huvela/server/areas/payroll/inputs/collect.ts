/**
 * Collecting a run's inputs (ADR 0052): pull every registered source for the run's population, map
 * facts to Pay Elements through the Legal Entity's Input Mapping, add the run's entries, and store
 * the result as one Input Set under one content hash, with each source's revision, the readings and
 * the mapping version.
 *
 * - `working`: refreshed on demand; the previous working set is discarded (its immutable rows stay).
 * - `candidate`: frozen at submission; the approval effect collects again and compares.
 * - `frozen`: the candidate stored at approval, with the findings snapshot and the lock.
 *
 * Internal to the area. Reads here run no access projection: the run is the subject, and every
 * screen reads the set back through the access module (`inputSet`, `runPerson`).
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { currency } from '../../../kernel/quantities';
import type { StreamWatch } from '../../../kernel/periods';
import type { TimelineReading } from '../../../kernel/timeline';
import { elementsForPayroll } from '../../pay';
import { contentHash } from '../runs/hash';
import { actorId } from '../runs/kinds';
import type { RunRow } from '../runs/store';
import { mappingOf } from './mapping';
import { type InputFactDraft, type Readiness, type RunScope, factTypes, inputSources } from './ports';
import { type InputSetState, type StoredReading, payrollEntry, payrollInputFact, payrollInputLine, payrollInputSet } from './schema';
import { benefitDifferenceType } from '../late-inputs/benefit-difference';

export type InputSetRow = typeof payrollInputSet.$inferSelect;
export type InputFactRow = typeof payrollInputFact.$inferSelect;
export type InputLineRow = typeof payrollInputLine.$inferSelect;
export type EntryRow = typeof payrollEntry.$inferSelect;

export const scopeOf = (run: RunRow): RunScope => ({
  runId: run.id,
  legalEntityId: run.legalEntityId,
  payScheduleId: run.payScheduleId,
  periodFrom: run.periodFrom,
  periodTo: run.periodTo,
  runKind: run.runKind,
  relationshipId: run.relationshipId,
});

/** The entries of a run's current revision that were not removed. */
export async function entriesOf(ctx: OperationContext, runId: Id): Promise<EntryRow[]> {
  return ctx.tx.select().from(payrollEntry)
    .where(and(eq(payrollEntry.organizationId, ctx.organization.id), eq(payrollEntry.runId, runId), isNull(payrollEntry.removedAt)));
}

/** What one collection found, before it is stored. */
export interface Collection {
  readonly population: readonly { readonly relationshipId: Id; readonly personId: Id }[];
  readonly facts: readonly (InputFactDraft & { readonly source: string })[];
  readonly readings: readonly TimelineReading<unknown>[];
  /** What the lock watches: the streams every source declared, with their subjects. */
  readonly watches: readonly StreamWatch[];
  readonly revisions: Readonly<Record<string, string>>;
  readonly mappingVersion: string;
  readonly hash: string;
}

/** Pulls every source for the run, without storing anything (the approval effect compares two of these). */
export async function pull(ctx: OperationContext, run: RunRow): Promise<Collection> {
  const scope = scopeOf(run);
  // A corrective supplementary run must not re-send the ordinary period's payable inputs.
  const sources = run.runKind === 'supplementary' && run.triggerRef?.startsWith('late:')
    ? inputSources().filter(source => source.id === 'late' || source.id === 'people')
    : inputSources();
  const members = new Map<Id, Id>();
  if (run.relationshipId && run.personId) members.set(run.relationshipId, run.personId);
  else {
    for (const source of sources) {
      for (const item of (await source.population?.(ctx, scope)) ?? []) members.set(item.relationshipId, item.personId);
    }
  }
  const entries = await entriesOf(ctx, run.id);
  for (const entry of entries) members.set(entry.relationshipId, entry.personId);
  const population = [...members].map(([relationshipId, personId]) => ({ relationshipId, personId })).sort((a, b) => a.relationshipId.localeCompare(b.relationshipId));
  const facts: (InputFactDraft & { source: string })[] = [];
  const readings: TimelineReading<unknown>[] = [];
  const watches = new Map<string, StreamWatch>();
  const revisions: Record<string, string> = {};
  for (const source of sources) {
    const collected = await source.collect(ctx, scope, population);
    const referenceOnly = (run.runKind === 'vacation' || run.runKind === 'termination' || run.runKind.startsWith('thirteenth_')) && source.id === 'pay';
    facts.push(...collected.facts.map(fact => ({ ...fact, source: source.id,
      factType: referenceOnly && fact.factType === 'pay.base_segment' ? 'individual.base_reference' : fact.factType,
    })));
    readings.push(...collected.readings);
    for (const watch of collected.watches) {
      if (!source.streams.includes(watch.stream)) throw new TypeError(`Input Source ${source.id} watches ${watch.stream}, which it does not declare`);
      watches.set(`${watch.stream}:${watch.subjectId}`, watch);
    }
    revisions[source.id] = collected.revision;
  }
  revisions.entries = contentHash(entries.map(entry => entry.id).sort());
  const mapping = await mappingOf(ctx, run.legalEntityId);
  const hash = contentHash({
    population: population.map(item => item.relationshipId),
    facts: facts.map(({ documentId: _documentId, ...fact }) => fact),
    entries: entries.map(entry => [entry.id, entry.elementId, entry.quantity, entry.valueAmount]),
    revisions,
    mapping: mapping.version,
  });
  return { population, facts, readings, watches: [...watches.values()], revisions, mappingVersion: mapping.version, hash };
}

/** Which sources moved between a stored set and a fresh pull; `population` when only the set changed. */
export function movedSources(fresh: Collection, stored: Pick<InputSetRow, 'sourceRevisions' | 'mappingVersion' | 'contentHash'>): string[] {
  if (fresh.hash === stored.contentHash) return [];
  const moved = Object.keys({ ...fresh.revisions, ...stored.sourceRevisions }).filter(source => fresh.revisions[source] !== stored.sourceRevisions[source]);
  if (fresh.mappingVersion !== stored.mappingVersion) moved.push('mapping');
  return moved.length > 0 ? moved.sort() : ['population'];
}

const storedReadings = (readings: readonly TimelineReading<unknown>[]): StoredReading[] => readings.map(reading => ({
  timeline: reading.timeline,
  subjectId: reading.subjectId,
  rowId: reading.state === 'known' ? reading.id : null,
  date: reading.state === 'known' ? reading.from : reading.knownFrom ?? '',
}));

/**
 * Stores a collection as an Input Set of the run's current revision: its facts, and the lines the
 * mapping and the entries give. A new `working` set discards the previous one.
 */
export async function storeSet(ctx: CommandContext, run: RunRow, collection: Collection, state: InputSetState): Promise<InputSetRow> {
  if (state === 'working' || state === 'candidate') {
    await ctx.tx.update(payrollInputSet)
      .set({ state: 'discarded' })
      .where(and(eq(payrollInputSet.organizationId, ctx.organization.id), eq(payrollInputSet.runId, run.id), inArray(payrollInputSet.state, ['working', 'candidate'])));
  }
  const [set] = await ctx.tx.insert(payrollInputSet).values({
    id: newId(),
    organizationId: ctx.organization.id,
    runId: run.id,
    revision: run.revision,
    state,
    contentHash: collection.hash,
    sourceRevisions: collection.revisions,
    readings: storedReadings(collection.readings),
    mappingVersion: collection.mappingVersion,
    collectedAt: ctx.clock.now(),
    collectedBy: actorId(ctx),
  }).returning();
  const types = factTypes();
  const mapping = await mappingOf(ctx, run.legalEntityId);
  const entries = await entriesOf(ctx, run.id);
  const elementIds = new Set<Id>(entries.map(entry => entry.elementId));
  const factIds: Id[] = [];
  for (const fact of collection.facts) {
    const id = newId();
    factIds.push(id);
    await ctx.tx.insert(payrollInputFact).values({
      id,
      organizationId: ctx.organization.id,
      setId: set!.id,
      runId: run.id,
      relationshipId: fact.relationshipId,
      personId: fact.personId,
      legalEntityId: run.legalEntityId,
      source: fact.source,
      factType: fact.factType,
      qualifier: fact.qualifier ?? '',
      quantity: fact.quantity ?? null,
      unit: fact.unit ?? null,
      segmentFrom: fact.from ?? null,
      segmentTo: fact.to ?? null,
      valueAmount: fact.amount ?? null,
      valueCurrency: fact.amount && fact.currency ? currency(fact.currency).code : null,
      detail: fact.detail ?? {},
      sourceRef: fact.sourceRef ?? null,
      documentId: fact.documentId ?? null,
    });
    const element = fact.source === 'late' && fact.factType === benefitDifferenceType
      ? fact.detail?.elementId as Id
      : types.get(fact.factType)?.mapped ? mapping.resolve(fact.factType, fact.qualifier ?? '') : null;
    if (element) elementIds.add(element);
  }
  const { elements } = await elementsForPayroll(ctx, { legalEntityId: run.legalEntityId, elementIds: [...elementIds], date: run.periodFrom });
  const classificationOf = (elementId: Id): Id | null => {
    const found = elements.get(elementId)?.classification;
    return found && typeof found === 'object' ? found.id : null;
  };
  for (const [index, fact] of collection.facts.entries()) {
    const type = types.get(fact.factType);
    const difference = fact.source === 'late' && fact.factType === benefitDifferenceType;
    if (!type?.mapped && !difference) continue;
    const elementId = difference ? fact.detail?.elementId as Id : mapping.resolve(fact.factType, fact.qualifier ?? '');
    if (!elementId) continue;
    const detail = fact.detail ?? {};
    if (type?.exactDeductionMapping) {
      const element = elements.get(elementId);
      if (!element || element.archived || element.kind !== 'deduction' || detail.elementId !== elementId
        || (element.classification !== 'not_applicable' && !classificationOf(elementId))) continue;
    }
    await ctx.tx.insert(payrollInputLine).values({
      organizationId: ctx.organization.id,
      setId: set!.id,
      runId: run.id,
      relationshipId: fact.relationshipId,
      personId: fact.personId,
      legalEntityId: run.legalEntityId,
      elementId,
      classificationId: classificationOf(elementId),
      factId: factIds[index] ?? null,
      source: fact.source,
      quantity: fact.quantity ?? null,
      unit: fact.unit ?? null,
      segmentFrom: fact.from ?? null,
      segmentTo: fact.to ?? null,
      valueAmount: fact.amount ?? null,
      valueCurrency: fact.amount && fact.currency ? currency(fact.currency).code : null,
      referenceAmount: typeof detail.rateAmount === 'string' ? detail.rateAmount : null,
      referenceCurrency: typeof detail.rateAmount === 'string' && typeof detail.rateCurrency === 'string' ? currency(detail.rateCurrency).code : null,
      referenceUnit: typeof detail.rateUnit === 'string' ? detail.rateUnit : null,
      derivation: fact.amount ? (detail.derivation as Record<string, unknown> | undefined) ?? { kind: 'entered' } : { kind: 'fact', factType: fact.factType },
      originPeriod: typeof detail.originPeriod === 'string' ? detail.originPeriod : null,
    });
  }
  for (const entry of entries) {
    await ctx.tx.insert(payrollInputLine).values({
      organizationId: ctx.organization.id,
      setId: set!.id,
      runId: run.id,
      relationshipId: entry.relationshipId,
      personId: entry.personId,
      legalEntityId: run.legalEntityId,
      elementId: entry.elementId,
      classificationId: classificationOf(entry.elementId),
      entryId: entry.id,
      source: 'entries',
      quantity: entry.quantity,
      unit: entry.unit,
      valueAmount: entry.valueAmount,
      valueCurrency: entry.valueCurrency,
      derivation: entry.derivation,
    });
  }
  return set!;
}

/** The latest set of a run in any of the given states, newest first. */
export async function latestSet(ctx: OperationContext, runId: Id, states: readonly InputSetState[]): Promise<InputSetRow | null> {
  const [row] = await ctx.tx.select().from(payrollInputSet)
    .where(and(eq(payrollInputSet.organizationId, ctx.organization.id), eq(payrollInputSet.runId, runId), inArray(payrollInputSet.state, [...states])))
    .orderBy(desc(payrollInputSet.collectedAt))
    .limit(1);
  return row ?? null;
}

/** The facts and lines of a set (no access projection: for findings and the package). */
export async function setContent(ctx: OperationContext, setId: Id): Promise<{ facts: InputFactRow[]; lines: InputLineRow[] }> {
  const facts = await ctx.tx.select().from(payrollInputFact)
    .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, setId)));
  const lines = await ctx.tx.select().from(payrollInputLine)
    .where(and(eq(payrollInputLine.organizationId, ctx.organization.id), eq(payrollInputLine.setId, setId)));
  return { facts, lines };
}

/** The readiness of every source for the run, by source id. */
export async function readinessOf(ctx: OperationContext, run: RunRow): Promise<ReadonlyMap<string, Readiness>> {
  const scope = scopeOf(run);
  const out = new Map<string, Readiness>();
  for (const source of inputSources()) out.set(source.id, await source.readiness(ctx, scope));
  return out;
}
