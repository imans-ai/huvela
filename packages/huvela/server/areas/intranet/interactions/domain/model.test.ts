import { describe, expect, it } from 'vitest';
import { Instant } from '../../../../kernel/time';
import { Duration } from '../../../../kernel/quantities';
import { mentionOutcome, rateLimit, shownState } from './model';

describe('the rate limits', () => {
  const now = Instant.parse('2026-11-16T12:00:00Z');
  const minutesAgo = (minutes: number) => Instant.minus(now, Duration.minutes(minutes));

  it('allows five posts an hour and names when the next one is accepted', () => {
    const four = [5, 10, 20, 30].map(minutesAgo);
    expect(rateLimit('post', four, now)).toEqual({ allowed: true });
    const five = [...four, minutesAgo(50)];
    expect(rateLimit('post', five, now)).toEqual({ allowed: false, retryAt: Instant.parse('2026-11-16T12:10:00Z') });
    expect(rateLimit('post', [...four, minutesAgo(61)], now)).toEqual({ allowed: true });
  });
});

describe('mentions', () => {
  it('are plain text for someone who cannot see the content, has left or is hidden', () => {
    expect(mentionOutcome({ self: false, standing: 'current', canSee: true })).toBeNull();
    expect(mentionOutcome({ self: false, standing: 'current', canSee: false })).toBe('cannot_see');
    expect(mentionOutcome({ self: false, standing: 'former', canSee: true })).toBe('former');
    expect(mentionOutcome({ self: false, standing: 'restricted', canSee: true })).toBe('restricted');
    expect(mentionOutcome({ self: true, standing: 'current', canSee: true })).toBe('self');
  });
});

describe('what a thread shows', () => {
  it('shows text, or a tombstone, and the hidden text only to its author and moderators', () => {
    expect(shownState({ moderation: 'clear', deleted: false, erased: false, authorOrModerator: false })).toEqual({ state: 'visible', text: true });
    expect(shownState({ moderation: 'clear', deleted: true, erased: false, authorOrModerator: true })).toEqual({ state: 'deleted_by_author', text: false });
    expect(shownState({ moderation: 'clear', deleted: false, erased: true, authorOrModerator: true })).toEqual({ state: 'erased', text: false });
    expect(shownState({ moderation: 'removed', deleted: false, erased: false, authorOrModerator: false })).toEqual({ state: 'removed', text: false });
    expect(shownState({ moderation: 'hidden_under_review', deleted: false, erased: false, authorOrModerator: true })).toEqual({ state: 'hidden', text: true });
    expect(shownState({ moderation: 'held', deleted: false, erased: false, authorOrModerator: false })).toEqual({ state: 'held', text: false });
  });
});
