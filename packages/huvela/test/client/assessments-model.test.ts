import { describe, expect, it } from 'vitest';
import { dotPercent, localized, statementKeys } from '../../app/areas/assessments/model';

describe('the assessments screens\' helpers', () => {
  it('pick the reader\'s locale, then the fallback, then English', () => {
    const text = { 'en': 'Extraversion', 'pt-br': 'Extroversão' };
    expect(localized(text, 'pt-BR')).toBe('Extroversão');
    expect(localized(text, 'es', 'pt-br')).toBe('Extroversão');
    expect(localized(text, 'es')).toBe('Extraversion');
    expect(localized(null, 'en')).toBe('');
  });

  it('place the dot on the line, clear of its ends', () => {
    expect(dotPercent(0)).toBe('4%');
    expect(dotPercent(0.5)).toBe('50%');
    expect(dotPercent(1)).toBe('96%');
    expect(dotPercent(2)).toBe('96%');
  });

  it('always give four statements, naming the professional of a supervised application', () => {
    expect(statementKeys({ notATest: true, supervised: false })).toEqual(['that_day_not_a_test', 'people_change', 'not_for_decisions', 'only_you']);
    expect(statementKeys({ notATest: false, supervised: true })).toEqual(['that_day', 'people_change', 'not_for_decisions', 'only_you_and_professional']);
  });
});
