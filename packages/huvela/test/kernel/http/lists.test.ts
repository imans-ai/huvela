/**
 * What every list read shares: its input, the search that ignores case and accents, the period and
 * the page.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { inPeriod, listOf, listOfText, listParams, matchesWords, pageOf, searchWords } from '../../../server/kernel/http';

describe('the input of a list read', () => {
  const schema = z.object({ ...listParams, state: listOf(['open', 'closed']), ids: listOfText });

  it('reads comma lists, absent meaning any', () => {
    expect(schema.parse({ state: 'open,closed,open', ids: 'a, b' })).toMatchObject({ state: ['open', 'closed'], ids: ['a', 'b'] });
    expect(schema.parse({})).toMatchObject({ state: [], ids: [] });
  });

  it('refuses a code it does not know and a page size above the most', () => {
    expect(schema.safeParse({ state: 'open,lost' }).success).toBe(false);
    expect(schema.safeParse({ pageSize: '500' }).success).toBe(false);
  });
});

describe('searching', () => {
  it('matches every word in some field, whatever the case and the accents', () => {
    const words = searchWords('  joão  SOUZA ');
    expect(words).toEqual(['joao', 'souza']);
    expect(matchesWords(words, 'João Paulo', 'Souza Lima')).toBe(true);
    expect(matchesWords(words, 'João Paulo', null)).toBe(false);
    expect(matchesWords(searchWords(''), null)).toBe(true);
  });
});

describe('periods and pages', () => {
  it('keeps the days of a period, both ends included', () => {
    expect(inPeriod('2026-01-31T23:00:00.000Z', { from: '2026-01-01', to: '2026-01-31' })).toBe(true);
    expect(inPeriod('2026-02-01', { from: '2026-01-01', to: '2026-01-31' })).toBe(false);
    expect(inPeriod('2025-12-31', { to: '2026-01-31' })).toBe(true);
  });

  it('answers one page with the total, the last page short', () => {
    const rows = Array.from({ length: 53 }, (_, index) => index);
    expect(pageOf(rows, { page: 3, pageSize: 25 })).toEqual({ items: [50, 51, 52], total: 53, page: 3, pageSize: 25 });
    expect(pageOf(rows, {})).toMatchObject({ page: 1, pageSize: 25, total: 53 });
  });
});
