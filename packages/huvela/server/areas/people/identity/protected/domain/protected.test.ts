import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../../kernel/time';
import { answerProblem, answerState, officialDeclarationValue, quotaExpiring, quotaStatusOn } from './protected';

const d = (text: string) => LocalDate.parse(text);

describe('a Voluntary Self-identification answer', () => {
  it('is in one of three states: not asked, declined or a value', () => {
    expect(answerState(undefined)).toEqual({ state: 'not_asked' });
    expect(answerState({ answer: 'not_asked', value: null })).toEqual({ state: 'not_asked' });
    expect(answerState({ answer: 'declined', value: null })).toEqual({ state: 'declined' });
    expect(answerState({ answer: 'value', value: 'non_binary' })).toEqual({ state: 'value', value: 'non_binary' });
  });

  it('takes a value only among the question\'s options', () => {
    expect(answerProblem('race', { state: 'value', value: 'brown' })).toBeNull();
    expect(answerProblem('race', { state: 'value', value: 'woman' })).toBe('unknown_option');
    expect(answerProblem('disability', { state: 'declined' })).toBeNull();
  });
});

describe('a declined Statutory Declaration', () => {
  it('becomes the official "not informed" code only through the pack\'s mapping', () => {
    expect(officialDeclarationValue({ answer: 'value', value: '2' }, '6')).toBe('2');
    expect(officialDeclarationValue({ answer: 'declined', value: null }, '6')).toBe('6');
    expect(officialDeclarationValue({ answer: 'declined', value: null }, null)).toBeNull();
  });
});

describe('Quota Eligibility on a date', () => {
  const eligible = { status: 'eligible' as const, validUntil: d('2026-06-30') };

  it('is expired past its last valid day', () => {
    expect(quotaStatusOn(eligible, d('2026-06-30'))).toBe('eligible');
    expect(quotaStatusOn(eligible, d('2026-07-01'))).toBe('expired');
    expect(quotaStatusOn({ status: 'eligible', validUntil: null }, d('2040-01-01'))).toBe('eligible');
  });

  it('keeps the other stored statuses whatever the date', () => {
    expect(quotaStatusOn({ status: 'pending', validUntil: d('2020-01-01') }, d('2026-01-01'))).toBe('pending');
    expect(quotaStatusOn({ status: 'not_eligible', validUntil: d('2020-01-01') }, d('2026-01-01'))).toBe('not_eligible');
    expect(quotaStatusOn({ status: 'expired', validUntil: null }, d('2026-01-01'))).toBe('expired');
  });

  it('is expiring within 30 days of its last valid day, and not once expired', () => {
    expect(quotaExpiring(eligible, d('2026-05-31'))).toBe(true);
    expect(quotaExpiring(eligible, d('2026-05-30'))).toBe(false);
    expect(quotaExpiring(eligible, d('2026-07-01'))).toBe(false);
    expect(quotaExpiring({ status: 'eligible', validUntil: null }, d('2026-05-31'))).toBe(false);
  });
});
