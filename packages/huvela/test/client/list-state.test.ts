/**
 * The pure half of `useHuvelaListState`: a list's search, filters and page written to the URL and
 * read back, counted for the toolbar, cleared, and sent to the list read.
 */
import { describe, expect, it } from 'vitest';
import {
  type ListFilterSpec, countFilters, dateOf, dayOf, defaultFilters, isNarrowed, listRequest, readListState, writeListQuery,
} from '../../app/kernel/screens/list-state';

const SPEC = {
  state: { kind: 'values' },
  actor: { kind: 'values', param: 'by' },
  worklist: { kind: 'value' },
  period: { kind: 'period' },
  withdrawn: { kind: 'flag' },
} as const satisfies ListFilterSpec;

const DEFAULTS = defaultFilters(SPEC, { state: ['open'] });

const period = (from: string, to: string) => ({ start: dateOf(from)!, end: dateOf(to)! });

describe('a list state in the URL', () => {
  it('reads the plain list from an empty query, defaults applied', () => {
    expect(readListState(SPEC, DEFAULTS, {}, 25)).toEqual({
      q: '',
      filters: { state: ['open'], actor: [], worklist: null, period: null, withdrawn: false },
      page: 1,
      pageSize: 25,
    });
  });

  it('writes the plain list as an empty query', () => {
    expect(writeListQuery(SPEC, DEFAULTS, readListState(SPEC, DEFAULTS, {}, 25), 25)).toEqual({});
  });

  it('round-trips every kind of filter, the search and the page', () => {
    const state = {
      q: 'Ana Souza',
      filters: { state: ['closed', 'open'], actor: ['u-1', 'u-2'], worklist: 'terms-ending', period: period('2026-01-05', '2026-02-10'), withdrawn: true },
      page: 3,
      pageSize: 50,
    };
    const query = writeListQuery(SPEC, DEFAULTS, state, 25);
    expect(query).toEqual({
      q: 'Ana Souza', state: 'closed,open', by: 'u-1,u-2', worklist: 'terms-ending', period: '2026-01-05..2026-02-10', withdrawn: '1', page: '3', size: '50',
    });
    const back = readListState(SPEC, DEFAULTS, query, 25);
    expect({ ...back, filters: { ...back.filters, period: null } }).toEqual({ ...state, filters: { ...state.filters, period: null } });
    expect(back.filters.period && [dayOf(back.filters.period.start), dayOf(back.filters.period.end)]).toEqual(['2026-01-05', '2026-02-10']);
  });

  it('writes an emptied filter whose default is not empty as any, and reads it back as nothing chosen', () => {
    const state = { ...readListState(SPEC, DEFAULTS, {}, 25), filters: { ...DEFAULTS, state: [] } };
    const query = writeListQuery(SPEC, DEFAULTS, state, 25);
    expect(query).toEqual({ state: 'any' });
    expect(readListState(SPEC, DEFAULTS, query, 25).filters.state).toEqual([]);
  });

  it('drops what it cannot read: a bad period, a page below one, a page size not offered', () => {
    const state = readListState(SPEC, DEFAULTS, { period: '2026-02-30..2026-03-01', page: '-4', size: '7' }, 25);
    expect(state.filters.period).toBeNull();
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(25);
  });

  it('orders a period given backwards', () => {
    const state = readListState(SPEC, DEFAULTS, { period: '2026-03-01..2026-02-01' }, 25);
    expect(state.filters.period && dayOf(state.filters.period.start)).toBe('2026-02-01');
  });

  it('keeps the page\'s own query keys and replaces its own', () => {
    const state = { ...readListState(SPEC, DEFAULTS, {}, 25), q: 'x' };
    expect(writeListQuery(SPEC, DEFAULTS, state, 25, { item: 'a1', q: 'old', page: '4', by: 'u-9' })).toEqual({ item: 'a1', q: 'x' });
  });
});

describe('counting and clearing filters', () => {
  it('counts the filters away from their default, not the search', () => {
    expect(countFilters(SPEC, DEFAULTS, DEFAULTS)).toBe(0);
    expect(countFilters(SPEC, DEFAULTS, { ...DEFAULTS, state: [] })).toBe(1);
    expect(countFilters(SPEC, DEFAULTS, { ...DEFAULTS, actor: ['u-1'], period: period('2026-01-01', '2026-01-31'), withdrawn: true })).toBe(3);
    expect(countFilters(SPEC, DEFAULTS, { ...DEFAULTS, state: ['open'] })).toBe(0);
  });

  it('gives fresh defaults each time, so clearing never shares an array with the page', () => {
    const first = defaultFilters(SPEC, { state: ['open'] });
    first.state.push('closed');
    expect(defaultFilters(SPEC, { state: ['open'] }).state).toEqual(['open']);
  });

  it('calls a list narrowed by a search or a filter away from its default, not by its defaults', () => {
    const neutral = defaultFilters(SPEC);
    const plain = readListState(SPEC, neutral, {}, 25);
    expect(isNarrowed(SPEC, neutral, plain)).toBe(false);
    expect(isNarrowed(SPEC, neutral, { ...plain, q: ' ana ' })).toBe(true);
    expect(isNarrowed(SPEC, neutral, { ...plain, filters: { ...plain.filters, withdrawn: true } })).toBe(true);
    const defaults = defaultFilters(SPEC, DEFAULTS);
    const atDefaults = readListState(SPEC, defaults, {}, 25);
    expect(isNarrowed(SPEC, defaults, atDefaults)).toBe(false);
    expect(isNarrowed(SPEC, defaults, readListState(SPEC, defaults, { state: 'any' }, 25))).toBe(true);
  });
});

describe('what the list read takes', () => {
  it('sends the search, each filter by its key, the period as first and last day, and the page', () => {
    const state = {
      q: '  souza ',
      filters: { state: ['open'], actor: [], worklist: null, period: period('2026-01-05', '2026-01-31'), withdrawn: true },
      page: 2,
      pageSize: 25,
    };
    expect(listRequest(SPEC, state)).toEqual({
      q: 'souza', state: 'open', actor: undefined, worklist: undefined, from: '2026-01-05', to: '2026-01-31', withdrawn: 'true', page: 2, pageSize: 25,
    });
  });
});
