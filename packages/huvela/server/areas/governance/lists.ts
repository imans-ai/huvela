/**
 * The Governance lists as the list grammar reads them: each takes `q`, its filters and a page, and
 * answers one page with the total. Each reads through the area's own list (which keeps the access
 * projection, the population and what a purpose that ended hides) and then searches, filters and
 * pages what the viewer may see, so nothing here widens what a viewer gets.
 *
 * - `searchRequests`: protocol and Person; state, right, standing; the day received.
 * - `searchConsents`: Person and purpose; state, purpose; the day given.
 * - `searchIncidents`: protocol, title and description; state, Data Class; the day the Organization became aware.
 * - `searchHolds`: Person, Legal Entity, reason and who placed it; in force or lifted, Legal Entity; the day placed.
 * - `searchDisposal`: the Persons and the Legal Entities of a batch's records; state; the day proposed.
 * - `searchRegistry`: activity code, module and legal basis (and the purposes the client's copy matched); module, Data Class, legal basis, awaiting.
 */
import type { DataClass } from '../../db/schema/columns';
import { type ListPage, defineQuery, inPeriod, matchesWords, pageOf, searchWords } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { type DisposalBatchState, type ProcessingRegistryView, type RegistryActivityView, processingRegistry } from '../../kernel/privacy';
import type { LocalDate } from '../../kernel/time';
import { type ConsentView, listConsents } from './consents';
import type { ConsentState } from './domain/consent';
import type { IncidentState } from './domain/incidents';
import type { RequestRight, RequestStanding, RequestState } from './domain/requests';
import { type IncidentView, listIncidents } from './incidents';
import { type RequestView, listRequests } from './requests';
import { type DisposalBatchItem, type HoldItem, disposalBatches, legalHolds } from './retention';

/** What every Governance list takes besides its own filters. */
export interface GovernanceListInput {
  readonly q?: string | null;
  /** The first and the last day of the period, inclusive. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

const any = <T>(chosen: readonly T[] | null | undefined, value: T) => !chosen || chosen.length === 0 || chosen.includes(value);
const anyOf = <T>(chosen: readonly T[] | null | undefined, values: readonly T[]) => !chosen || chosen.length === 0 || values.some(value => chosen.includes(value));

export interface RequestListInput extends GovernanceListInput {
  readonly state?: readonly RequestState[] | null;
  readonly right?: readonly RequestRight[] | null;
  readonly standing?: readonly RequestStanding[] | null;
}

/** Data-subject requests, open ones first by deadline. */
export const searchRequests = defineQuery('governance.searchRequests', async (ctx, input: RequestListInput): Promise<ListPage<RequestView>> => {
  const words = searchWords(input.q);
  const rows = await listRequests(ctx, { state: 'all' });
  return pageOf(rows.filter(row => any(input.state, row.state)
    && any(input.right, row.right)
    && any(input.standing, row.standing)
    && inPeriod(row.receivedOn, input)
    && matchesWords(words, row.protocol, row.personName)), input);
});

export interface ConsentListInput extends GovernanceListInput {
  readonly state?: readonly ConsentState[] | null;
  readonly purpose?: readonly string[] | null;
}

/** Consents for optional processing, with the purposes the viewer's consents name (for the filter). */
export const searchConsents = defineQuery('governance.searchConsents', async (ctx, input: ConsentListInput): Promise<ListPage<ConsentView> & { purposes: { code: string; label: ConsentView['purposeLabel'] }[] }> => {
  const words = searchWords(input.q);
  const rows = await listConsents(ctx, { includeWithdrawn: true });
  const purposes = new Map<string, ConsentView['purposeLabel']>();
  for (const row of rows) if (!purposes.has(row.purpose)) purposes.set(row.purpose, row.purposeLabel);
  const found = rows.filter(row => any(input.state, row.state)
    && any(input.purpose, row.purpose)
    && inPeriod(row.givenAt, input)
    && matchesWords(words, row.personName, row.purpose, ...Object.values(row.purposeLabel.labels), row.guardianName));
  return { ...pageOf(found, input), purposes: [...purposes.entries()].map(([code, label]) => ({ code, label })) };
});

export interface IncidentListInput extends GovernanceListInput {
  readonly state?: readonly IncidentState[] | null;
  readonly dataClass?: readonly DataClass[] | null;
}

/** Incident records, open ones first. */
export const searchIncidents = defineQuery('governance.searchIncidents', async (ctx, input: IncidentListInput): Promise<ListPage<IncidentView>> => {
  const words = searchWords(input.q);
  const rows = await listIncidents(ctx, { includeClosed: true });
  return pageOf(rows.filter(row => any(input.state, row.state)
    && anyOf(input.dataClass, row.dataClasses)
    && inPeriod(row.awareOn, input)
    && matchesWords(words, row.protocol, row.title, row.description)), input);
});

export interface HoldListInput extends GovernanceListInput {
  readonly state?: readonly ('in_force' | 'lifted')[] | null;
  readonly legalEntityId?: readonly Id[] | null;
}

/** Legal Holds, those in force first. */
export const searchHolds = defineQuery('governance.searchHolds', async (ctx, input: HoldListInput): Promise<ListPage<HoldItem>> => {
  const words = searchWords(input.q);
  const rows = await legalHolds(ctx, { includeLifted: true });
  const ordered = [...rows.filter(row => row.inForce), ...rows.filter(row => !row.inForce)];
  return pageOf(ordered.filter(row => any(input.state, row.inForce ? 'in_force' : 'lifted')
    && (!input.legalEntityId || input.legalEntityId.length === 0 || (row.legalEntityId !== null && input.legalEntityId.includes(row.legalEntityId)))
    && inPeriod(row.placedAt, input)
    && matchesWords(words, row.personName, row.legalEntityName, row.reason, row.placedByName, row.activity)), input);
});

export interface DisposalListInput extends GovernanceListInput {
  readonly state?: readonly DisposalBatchState[] | null;
}

/** Disposal batches, newest first. */
export const searchDisposal = defineQuery('governance.searchDisposal', async (ctx, input: DisposalListInput): Promise<ListPage<DisposalBatchItem>> => {
  const words = searchWords(input.q);
  const rows = await disposalBatches(ctx, { includeExecuted: true });
  return pageOf(rows.filter(row => any(input.state, row.state)
    && inPeriod(row.proposedAt, input)
    && matchesWords(words, row.proposedByName, row.approvedByName, ...row.items.flatMap(item => [item.personName, item.legalEntityName, item.activity]))), input);
});

export interface RegistryListInput {
  readonly q?: string | null;
  /** Activities whose purpose, in the viewer's language, holds the search (the copy is the client's). */
  readonly purposeMatches?: readonly string[] | null;
  readonly module?: readonly string[] | null;
  readonly dataClass?: readonly DataClass[] | null;
  readonly legalBasis?: readonly string[] | null;
  /** Only activities whose minimum awaits validation or whose period awaits confirmation somewhere. */
  readonly awaiting?: boolean | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

const awaits = (activity: RegistryActivityView) => activity.legalEntities.some(entity => entity.period.awaitingConfirmation
  || entity.legalMinimum?.awaitingValidation === true
  || entity.legalBasisArticle?.awaitingValidation === true);

/** The record of processing operations today, one activity per row, with the modules and bases its filters offer. */
export const searchRegistry = defineQuery('governance.searchRegistry', async (ctx, input: RegistryListInput): Promise<ListPage<RegistryActivityView> & { on: LocalDate; modules: string[]; legalBases: string[] }> => {
  const registry: ProcessingRegistryView = await processingRegistry(ctx, {});
  const words = searchWords(input.q);
  const matched = new Set(input.purposeMatches ?? []);
  const found = registry.activities.filter(activity => any(input.module, activity.module)
    && anyOf(input.dataClass, activity.dataClasses)
    && any(input.legalBasis, activity.legalBasis)
    && (!input.awaiting || awaits(activity))
    && (matched.has(activity.activity) || matchesWords(words, activity.activity, activity.module, activity.legalBasis)));
  return {
    ...pageOf(found, input),
    on: registry.on,
    modules: [...new Set(registry.activities.map(activity => activity.module))].sort(),
    legalBases: [...new Set(registry.activities.map(activity => activity.legalBasis))].sort(),
  };
});
