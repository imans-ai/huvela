import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../kernel/time';
import { campaignTotals, isOld, offerExpired, offerExpiresOn, recipientAllowed, retakeOpensOn, shareState, shareWindow, validUntil } from './lifecycle';

const day = (text: string) => LocalDate.parse(text);

describe('offers and validity', () => {
  it('lets an offer expire 30 days after it was made', () => {
    const expires = offerExpiresOn(day('2026-11-01'));
    expect(expires).toBe('2026-12-01');
    expect(offerExpired(expires, day('2026-11-30'))).toBe(false);
    expect(offerExpired(expires, day('2026-12-01'))).toBe(true);
    expect(offerExpired(null, day('2030-01-01'))).toBe(false);
  });

  it('keeps a result valid for its months and opens a re-take after the interval', () => {
    const until = validUntil(day('2026-03-10'), 24);
    expect(until).toBe('2028-03-09');
    expect(isOld(until, day('2028-03-09'))).toBe(false);
    expect(isOld(until, day('2028-03-10'))).toBe(true);
    expect(retakeOpensOn(day('2026-03-10'), 6)).toBe('2026-09-10');
  });
});

describe('Result Shares', () => {
  const today = day('2026-11-14');

  it('lasts 90 days by default, 365 at most, never beyond the result\'s validity', () => {
    expect(shareWindow({ today, validUntil: day('2028-01-01') })).toEqual({ startsOn: today, expiresOn: '2027-02-12' });
    expect(shareWindow({ today, days: 365, validUntil: day('2028-01-01') })).toEqual({ startsOn: today, expiresOn: '2027-11-14' });
    expect(shareWindow({ today, days: 90, validUntil: day('2026-12-01') })).toEqual({ startsOn: today, expiresOn: '2026-12-02' });
    expect(shareWindow({ today, days: 366, validUntil: day('2028-01-01') })).toEqual({ refused: 'share_days' });
    expect(shareWindow({ today, days: 0, validUntil: day('2028-01-01') })).toEqual({ refused: 'share_days' });
    expect(shareWindow({ today, validUntil: day('2026-11-13') })).toEqual({ refused: 'result_old' });
  });

  it('is active until its day, then expired, unless it was ended', () => {
    expect(shareState({ expiresOn: day('2026-11-15'), endReason: null }, today)).toBe('active');
    expect(shareState({ expiresOn: today, endReason: null }, today)).toBe('expired');
    expect(shareState({ expiresOn: day('2027-01-01'), endReason: 'manager_changed' }, today)).toBe('manager_changed');
  });

  it('names a Person or the manager, never a hiring team, a recruiter on a Candidacy or a Candidacy', () => {
    expect(recipientAllowed('person')).toBe(true);
    expect(recipientAllowed('manager')).toBe(true);
    expect(recipientAllowed('hiring_team')).toBe(false);
    expect(recipientAllowed('candidacy')).toBe(false);
    expect(recipientAllowed('recruiter')).toBe(false);
  });
});

describe('campaign totals', () => {
  it('shows nothing under ten invited', () => {
    expect(campaignTotals(9, 9)).toEqual({ shown: false, minimum: 10 });
  });

  it('shows the invited count and completion as a bucket from ten', () => {
    expect(campaignTotals(10, 2)).toEqual({ shown: true, invited: 10, completion: 'under_25' });
    expect(campaignTotals(14, 9)).toEqual({ shown: true, invited: 14, completion: '50_to_75' });
    expect(campaignTotals(12, 3)).toEqual({ shown: true, invited: 12, completion: '25_to_50' });
    expect(campaignTotals(10, 10)).toEqual({ shown: true, invited: 10, completion: '75_or_more' });
  });
});
