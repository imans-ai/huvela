import { describe, expect, it } from 'vitest';
import { effectivePart, effectivePreference, initialPart, publicationOf, visibleTo } from './publication';
import type { PartState } from './model';

const shown = (parts: PartState[], overrides: Partial<Parameters<typeof publicationOf>[0]> = {}) =>
  publicationOf({ state: 'active', audience: 'public', parts, wallOn: true, restricted: false, ...overrides });

describe('a recipient’s preference', () => {
  it('is their own choice, else the Organization’s default; a Visibility Restriction forces only_to_me', () => {
    expect(effectivePreference({ chosen: null, organizationDefault: 'publicly' })).toBe('publicly');
    expect(effectivePreference({ chosen: 'ask_me_first', organizationDefault: 'publicly' })).toBe('ask_me_first');
    expect(effectivePreference({ chosen: 'only_to_me', organizationDefault: 'ask_me_first' })).toBe('only_to_me');
    expect(effectivePreference({ chosen: 'publicly', organizationDefault: 'publicly', restricted: true })).toBe('only_to_me');
  });

  it('gives each part when the Recognition is given', () => {
    expect(initialPart({ audience: 'public', preference: 'publicly', linked: true })).toBe('allowed');
    expect(initialPart({ audience: 'public', preference: 'ask_me_first', linked: true })).toBe('pending');
    expect(initialPart({ audience: 'public', preference: 'only_to_me', linked: true })).toBe('private');
    expect(initialPart({ audience: 'private', preference: 'publicly', linked: true })).toBe('private');
    expect(initialPart({ audience: 'public', preference: 'publicly', linked: false })).toBe('awaiting_recipient');
    expect(initialPart({ audience: 'private', preference: 'publicly', linked: false })).toBe('awaiting_recipient');
  });

  it('applies to a waiting part from the day the recipient has a Host User', () => {
    expect(effectivePart({ state: 'awaiting_recipient', audience: 'public', preference: 'ask_me_first', linked: false })).toBe('awaiting_recipient');
    expect(effectivePart({ state: 'awaiting_recipient', audience: 'public', preference: 'ask_me_first', linked: true })).toBe('pending');
    expect(effectivePart({ state: 'awaiting_recipient', audience: 'public', preference: 'publicly', linked: true })).toBe('allowed');
    expect(effectivePart({ state: 'private', audience: 'public', preference: 'publicly', linked: true })).toBe('private');
  });
});

describe('the publication rule over several recipients', () => {
  it('is public only when every recipient allows it', () => {
    expect(shown(['allowed'])).toBe('public');
    expect(shown(['allowed', 'allowed', 'allowed'])).toBe('public');
    expect(shown(['allowed', 'pending'])).toBe('waiting');
    expect(shown(['allowed', 'awaiting_recipient'])).toBe('waiting');
    // One name is never redacted from a message that still identifies them: one private part keeps it private.
    expect(shown(['allowed', 'private', 'pending'])).toBe('private');
  });

  it('is removed everywhere when a recipient hides it, the author withdraws it or a moderator hides it', () => {
    expect(shown(['allowed', 'hidden'])).toBe('removed');
    expect(shown(['allowed'], { state: 'withdrawn' })).toBe('removed');
    expect(shown(['allowed'], { state: 'hidden_by_moderator' })).toBe('removed');
  });

  it('stays between author and recipients when asked, when the wall is off or when someone on it is restricted', () => {
    expect(shown(['allowed'], { audience: 'private' })).toBe('private');
    expect(shown(['allowed'], { wallOn: false })).toBe('private');
    expect(shown(['allowed'], { restricted: true })).toBe('private');
  });

  it('shows author and recipients what is not removed, and colleagues only what is public', () => {
    expect(visibleTo('private', 'author')).toBe(true);
    expect(visibleTo('waiting', 'recipient')).toBe(true);
    expect(visibleTo('waiting', 'colleague')).toBe(false);
    expect(visibleTo('public', 'colleague')).toBe(true);
    expect(visibleTo('removed', 'author')).toBe(false);
    expect(visibleTo('removed', 'recipient')).toBe(false);
  });
});
