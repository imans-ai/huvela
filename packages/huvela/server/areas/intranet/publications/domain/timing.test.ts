import { describe, expect, it } from 'vitest';
import { Instant, TimeZone } from '../../../../kernel/time';
import { checkPin, checkTiming, dayOf, latestPinEnd, outsideWorkingHours, pinActive } from './timing';
import { excerptOf, pickVariant, reviewRequired } from './model';
import { publicationWarnings, unacknowledged } from './warnings';

const NOW = Instant.parse('2026-11-14T12:00:00Z');
const at = (text: string) => Instant.parse(text);
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const MANAUS = TimeZone.parse('America/Manaus');

describe('schedule and expiry', () => {
  it('takes now or a later instant and an expiry after the publication', () => {
    expect(checkTiming({ at: null, expiresAt: null, now: NOW })).toBeNull();
    expect(checkTiming({ at: at('2026-11-20T09:00:00Z'), expiresAt: at('2026-12-20T09:00:00Z'), now: NOW })).toBeNull();
    expect(checkTiming({ at: at('2026-11-14T11:59:30Z'), expiresAt: null, now: NOW })).toBeNull();
  });

  it('refuses a schedule in the past and an expiry before the publication', () => {
    expect(checkTiming({ at: at('2026-11-13T09:00:00Z'), expiresAt: null, now: NOW })).toBe('schedule_in_past');
    expect(checkTiming({ at: null, expiresAt: at('2026-11-14T11:00:00Z'), now: NOW })).toBe('expiry_before_publication');
    expect(checkTiming({ at: at('2026-11-20T09:00:00Z'), expiresAt: at('2026-11-20T09:00:00Z'), now: NOW })).toBe('expiry_before_publication');
  });
});

describe('pins', () => {
  it('ends a pin within 30 days and no later than the expiry', () => {
    expect(latestPinEnd(NOW, null)).toBe('2026-12-14T12:00:00.000Z');
    expect(latestPinEnd(NOW, at('2026-11-20T00:00:00Z'))).toBe('2026-11-20T00:00:00.000Z');
    expect(latestPinEnd(NOW, at('2027-01-20T00:00:00Z'))).toBe('2026-12-14T12:00:00.000Z');
  });

  it('pins only a published important announcement, to a future end inside the limit', () => {
    const base = { now: NOW, priority: 'important' as const, published: true, expiresAt: null };
    expect(checkPin({ ...base, until: at('2026-12-01T00:00:00Z') })).toBeNull();
    expect(checkPin({ ...base, until: null, priority: 'normal' })).toBeNull();
    expect(checkPin({ ...base, until: at('2026-12-01T00:00:00Z'), priority: 'normal' })).toBe('pin_not_important');
    expect(checkPin({ ...base, until: at('2026-12-01T00:00:00Z'), published: false })).toBe('pin_not_published');
    expect(checkPin({ ...base, until: NOW })).toBe('pin_in_past');
    expect(checkPin({ ...base, until: at('2026-12-14T12:00:01Z') })).toBe('pin_too_long');
    expect(checkPin({ ...base, until: at('2026-11-25T00:00:00Z'), expiresAt: at('2026-11-24T00:00:00Z') })).toBe('pin_too_long');
  });

  it('is active until its end', () => {
    expect(pinActive(at('2026-11-14T12:00:01Z'), NOW)).toBe(true);
    expect(pinActive(NOW, NOW)).toBe(false);
    expect(pinActive(null, NOW)).toBe(false);
  });
});

describe('working hours and days', () => {
  it('reads working hours in the Issuer zone, weekdays 08:00 to 18:00', () => {
    // Saturday 14 November 2026.
    expect(outsideWorkingHours(at('2026-11-14T13:00:00Z'), SAO_PAULO)).toBe(true);
    // Monday 16 November, 10:00 in São Paulo (UTC-3).
    expect(outsideWorkingHours(at('2026-11-16T13:00:00Z'), SAO_PAULO)).toBe(false);
    // Monday, 07:59 in São Paulo, and 18:00.
    expect(outsideWorkingHours(at('2026-11-16T10:59:00Z'), SAO_PAULO)).toBe(true);
    expect(outsideWorkingHours(at('2026-11-16T21:00:00Z'), SAO_PAULO)).toBe(true);
    // 21:30 UTC on Monday is 17:30 in Manaus (UTC-4): still working hours there.
    expect(outsideWorkingHours(at('2026-11-16T21:30:00Z'), MANAUS)).toBe(false);
  });

  it('names the day of an instant in a zone', () => {
    expect(dayOf(at('2026-11-17T02:00:00Z'), SAO_PAULO)).toBe('2026-11-16');
    expect(dayOf(at('2026-11-17T02:00:00Z'), TimeZone.utc)).toBe('2026-11-17');
  });
});

describe('variants, excerpts and review', () => {
  const variants = [{ locale: 'pt-br', title: 'Olá' }, { locale: 'en', title: 'Hello' }];

  it('gives the reader their language, else the authoritative variant labelled as a fallback', () => {
    expect(pickVariant(variants, { locale: 'en', authoritative: 'pt-br' })).toEqual({ variant: variants[1], fallback: false });
    expect(pickVariant(variants, { locale: 'es', authoritative: 'pt-br' })).toEqual({ variant: variants[0], fallback: true });
    expect(pickVariant(variants, { locale: null, authoritative: 'pt-br' })).toEqual({ variant: variants[0], fallback: false });
    expect(pickVariant([], { locale: 'en', authoritative: 'pt-br' })).toBeNull();
  });

  it('cuts an excerpt at a word', () => {
    expect(excerptOf('short text')).toBe('short text');
    expect(excerptOf('one two three four five six', 15)).toBe('one two three…');
  });

  it('reviews important announcements and every one of an Issuer that reviews all', () => {
    expect(reviewRequired({ priority: 'important', issuerReviewsAll: false })).toBe(true);
    expect(reviewRequired({ priority: 'normal', issuerReviewsAll: true })).toBe(true);
    expect(reviewRequired({ priority: 'normal', issuerReviewsAll: false })).toBe(false);
  });
});

describe('the warnings of checkPublication', () => {
  const quiet = { addressed: 40, outsideSpace: 0, category: 'general', outsideWorkingHours: false, collisions: 0, countries: 1, variants: 1 };

  it('says nothing for an ordinary announcement', () => {
    expect(publicationWarnings(quiet)).toEqual([]);
  });

  it('warns on each fact, in a fixed order', () => {
    expect(publicationWarnings({ ...quiet, addressed: 0, outsideWorkingHours: true, collisions: 2, outsideSpace: 3, category: 'safety', countries: 2 }).map(warning => warning.code))
      .toEqual(['audience_size', 'outside_working_hours', 'collision', 'outside_space', 'missing_variant']);
    expect(publicationWarnings({ ...quiet, addressed: 500 })).toEqual([{ code: 'audience_size', params: { count: 500 } }]);
  });

  it('warns about people outside the Space only for safety and operations', () => {
    expect(publicationWarnings({ ...quiet, outsideSpace: 3 })).toEqual([]);
    expect(publicationWarnings({ ...quiet, outsideSpace: 3, category: 'operations' })).toEqual([{ code: 'outside_space', params: { count: 3 } }]);
  });

  it('lists the codes left unacknowledged', () => {
    const warnings = publicationWarnings({ ...quiet, collisions: 1, countries: 2 });
    expect(unacknowledged(warnings, ['collision'])).toEqual(['missing_variant']);
    expect(unacknowledged(warnings, ['missing_variant', 'collision'])).toEqual([]);
  });
});
