/**
 * The client half of search, "For you now" and the phone cap on Home cards: pure helpers of
 * `app/kernel/nav`.
 */
import { describe, expect, it } from 'vitest';
import { PHONE_CARD_CAP, behindMore } from '../../app/kernel/nav/arrange';
import { textOf } from '../../app/kernel/nav/for-you';
import { type SearchResponse, outcomeOf, searchable } from '../../app/kernel/nav/search-view';

describe('search results on the client', () => {
  const response: SearchResponse = {
    text: 'vacation',
    groups: [
      { key: 'services.articles', labelKey: 'huvela.services.search.articles', state: 'found', hits: [{ title: 'Vacation request', href: '/huvela/x', kind: 'article' }], more: false },
      { key: 'directory.people', labelKey: 'huvela.directory.search.people', state: 'unavailable' },
    ],
  };

  it('separates what was found from the sources that could not answer', () => {
    const outcome = outcomeOf(response);
    expect(outcome.found.map(group => group.key)).toEqual(['services.articles']);
    expect(outcome.unavailable.map(group => group.key)).toEqual(['directory.people']);
  });

  it('searches text of two letters or more', () => {
    expect(searchable('')).toBe(false);
    expect(searchable(' a ')).toBe(false);
    expect(searchable('ab')).toBe(true);
    expect(searchable('éé')).toBe(true);
  });
});

describe('words of a "For you now" item', () => {
  const t = (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`;

  it('uses a record\'s own text as it is and translates a key with its parameters', () => {
    expect(textOf('Approve vacation', t)).toBe('Approve vacation');
    expect(textOf({ key: 'huvela.inbox.for_you.waiting' }, t)).toBe('huvela.inbox.for_you.waiting');
    expect(textOf({ key: 'huvela.inbox.for_you.waiting', params: { count: 2 } }, t)).toBe('huvela.inbox.for_you.waiting{"count":2}');
  });
});

describe('the phone cap on Home cards', () => {
  it('puts the cards past the cap behind "More" until it is pressed', () => {
    expect(PHONE_CARD_CAP).toBe(4);
    expect([0, 1, 2, 3, 4, 5].map(index => behindMore(index, false))).toEqual([false, false, false, false, true, true]);
    expect([4, 5].map(index => behindMore(index, true))).toEqual([false, false]);
  });
});
