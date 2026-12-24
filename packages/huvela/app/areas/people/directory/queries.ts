/**
 * The composables of the `directory` client group: one per read and one per command of its routes,
 * so pages and components never write a path. `useDirectory` is the group's main composable.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { UnitSummary } from '../../org';
import { unitSummaryOf } from './chart-graph';
import type { DirectoryCardView, DirectoryKind, DirectoryPage, IncomingCard, OrgChartMode, OrgChartView, RestrictionView, RestrictionsView, TypeaheadItem } from './types';

const BASE = '/api/huvela/ui/people/directory';

export interface DirectoryQuery {
  readonly text: string;
  readonly unitId: string | null;
  readonly legalEntityId: string | null;
  readonly kind: DirectoryKind | null;
  readonly page: number;
  readonly pageSize: number;
}

/** A page of the Directory; reads again whenever the query changes. Empty only when nothing narrows it. */
export function useDirectory(query: MaybeRefOrGetter<DirectoryQuery>): HuvelaQuery<DirectoryPage> {
  return useHuvelaQuery<DirectoryPage>(BASE, {
    query: () => {
      const value = toValue(query);
      const params: Record<string, string | number> = { page: value.page, pageSize: value.pageSize };
      if (value.text.trim()) params.text = value.text.trim();
      if (value.unitId) params.unitId = value.unitId;
      if (value.legalEntityId) params.legalEntityId = value.legalEntityId;
      if (value.kind) params.kind = value.kind;
      return params as QueryParams;
    },
    isEmpty: (data) => {
      const value = toValue(query);
      return data.total === 0 && !value.text.trim() && !value.unitId && !value.legalEntityId && !value.kind;
    },
  });
}

export function useDirectoryCard(personId: MaybeRefOrGetter<string>): HuvelaQuery<DirectoryCardView> {
  return useHuvelaQuery<DirectoryCardView>(() => `${BASE}/cards/${toValue(personId)}`);
}

/** Suggestions for a picker; nothing is asked until a word is typed. */
export function useDirectoryTypeahead(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly TypeaheadItem[]> {
  return useHuvelaQuery<{ items: readonly TypeaheadItem[] }, readonly TypeaheadItem[]>(`${BASE}/typeahead`, {
    query: () => ({ text: toValue(text).trim() }),
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

export function useIncomingColleagues(): HuvelaQuery<readonly IncomingCard[]> {
  return useHuvelaQuery<{ items: readonly IncomingCard[] }, readonly IncomingCard[]>(`${BASE}/incoming`, {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

export interface OrgChartQuery {
  readonly rootUnitId: string | null;
  readonly personId: string | null;
  readonly depth: number;
  readonly dottedLines: boolean;
  /** The date the chart is read at (`YYYY-MM-DD`); today when empty. */
  readonly date?: string | null;
  /** `units` (the default) or `people` (reporting lines). */
  readonly view?: OrgChartMode;
}

/** A window of the org chart; reads again when the root, the depth, the date, the view or the dotted-line toggle changes. */
export function useOrgChart(query: MaybeRefOrGetter<OrgChartQuery>): HuvelaQuery<OrgChartView> {
  return useHuvelaQuery<OrgChartView>(`${BASE}/chart`, {
    query: () => {
      const value = toValue(query);
      const params: Record<string, string | number> = { depth: value.depth, dottedLines: value.dottedLines ? 'true' : 'false' };
      if (value.rootUnitId) params.rootUnitId = value.rootUnitId;
      else if (value.personId) params.personId = value.personId;
      if (value.date) params.date = value.date;
      if (value.view) params.view = value.view;
      return params as QueryParams;
    },
    isEmpty: data => (data.view === 'people' ? (data.reports?.nodes.length ?? 0) === 0 : data.units.length === 0),
  });
}

/**
 * The head, Acting Manager and headcount of every unit as of a date, for the boxes of the structure
 * chart in `org` (registered with `registerUnitSummary`). It is the Directory's chart read, so a
 * restricted person stays a placeholder and a viewer without the Directory Permission is told no.
 */
export function useUnitSummaries(on: MaybeRefOrGetter<string>): HuvelaQuery<Readonly<Record<string, UnitSummary>>> {
  return useHuvelaQuery<OrgChartView, Readonly<Record<string, UnitSummary>>>(`${BASE}/chart`, {
    query: () => {
      const date = toValue(on);
      return { depth: 50, view: 'units', dottedLines: 'false', ...(date ? { date } : {}) };
    },
    select: view => Object.fromEntries(view.units.map(unit => [unit.id, unitSummaryOf(unit)])),
  });
}

export function useVisibilityRestrictions(personId: MaybeRefOrGetter<string>): HuvelaQuery<RestrictionsView> {
  return useHuvelaQuery<RestrictionsView>(`${BASE}/restrictions`, {
    query: () => ({ personId: toValue(personId) }),
    isEmpty: data => data.items.length === 0,
  });
}

export interface SetRestrictionPayload {
  readonly personId: string;
  readonly reason: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
}

export function useSetVisibilityRestriction(): HuvelaCommand<SetRestrictionPayload, RestrictionView> {
  return useHuvelaCommand<SetRestrictionPayload, RestrictionView>('POST', `${BASE}/restrictions`);
}

export function useLiftVisibilityRestriction(restrictionId: MaybeRefOrGetter<string>): HuvelaCommand<{ on: string | null; reason: string | null }, RestrictionView> {
  return useHuvelaCommand<{ on: string | null; reason: string | null }, RestrictionView>('POST', () => `${BASE}/restrictions/${toValue(restrictionId)}/lift`);
}
