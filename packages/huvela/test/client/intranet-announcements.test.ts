/**
 * The Follow-up List's pure client logic: the shown state of a row (a qualifier replaces the
 * split), the bar's segments (the split only when the list may show it, the terminal states
 * always), and the names of a chosen segment in the server's order.
 */
import { describe, expect, it } from 'vitest';
import { followUpNames, followUpSegments, isShownState, shownState } from '../../app/areas/intranet/announcements/followup';
import type { FollowUpPerson } from '../../app/areas/intranet/announcements/types';

const person = (name: string, state: FollowUpPerson['state'], qualifier: FollowUpPerson['qualifier'] = null): FollowUpPerson => ({
  personId: name,
  label: { personId: name, name, standing: 'current' },
  state,
  qualifier,
  acceptance: null,
});

const people = [
  person('Abel', 'opened_not_confirmed'),
  person('Bruna', 'confirmed'),
  person('Celso', 'told_in_person'),
  person('Dora', 'pending', 'paused'),
  person('Elias', 'not_opened'),
  person('Iago', 'pending', 'no_sign_in'),
];

describe('the Follow-up List bar', () => {
  it('shows a qualifier in place of the split', () => {
    expect(people.map(shownState)).toEqual(['opened_not_confirmed', 'confirmed', 'told_in_person', 'paused', 'not_opened', 'no_sign_in']);
  });

  it('has the split only when the detail may be shown, and always the terminal states', () => {
    expect(followUpSegments({ detail: true, people })).toEqual([
      { key: 'not_opened', count: 1 },
      { key: 'opened_not_confirmed', count: 1 },
      { key: 'paused', count: 1 },
      { key: 'no_sign_in', count: 1 },
      { key: 'told_in_person', count: 1 },
      { key: 'confirmed', count: 1 },
      { key: 'not_applicable', count: 0 },
    ]);
    const withheld = [person('Abel', 'pending'), person('Bruna', 'confirmed')];
    expect(followUpSegments({ detail: false, people: withheld }).map(segment => segment.key)).toEqual(['pending', 'told_in_person', 'confirmed', 'not_applicable']);
  });

  it('filters the names by the chosen segment, keeping the order by name', () => {
    expect(followUpNames(people, null).map(item => item.personId)).toEqual(['Abel', 'Bruna', 'Celso', 'Dora', 'Elias', 'Iago']);
    expect(followUpNames(people, 'paused').map(item => item.personId)).toEqual(['Dora']);
    expect(followUpNames(people, 'not_applicable')).toEqual([]);
    expect(isShownState('paused')).toBe(true);
    expect(isShownState('overdue')).toBe(false);
    expect(isShownState(null)).toBe(false);
  });
});
