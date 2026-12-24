import { describe, expect, it } from 'vitest';
import { defineNumberSeries, formatNumber, scopeKey } from './series';

describe('number series declarations', () => {
  const protocol = defineNumberSeries({ code: 'approvals.protocol', scope: ['legalEntityId', 'year'], format: 'P-{year}/{seq:6}' });

  it('write numbers in the declared format', () => {
    expect(formatNumber(protocol, { legalEntityId: 'le-1', year: 2026 }, 42)).toBe('P-2026/000042');
    expect(formatNumber(defineNumberSeries({ code: 'people.registration', format: '{seq}' }), {}, 1234567)).toBe('1234567');
  });

  it('key each scope by its values in declared order', () => {
    expect(scopeKey(protocol, { year: 2026, legalEntityId: 'a;b=c' })).toBe('legalEntityId=a%3Bb%3Dc;year=2026');
    expect(scopeKey(defineNumberSeries({ code: 'people.registration', format: '{seq}' }), {})).toBe('');
  });

  it('refuse missing or unknown scope values', () => {
    expect(() => scopeKey(protocol, { year: 2026 } as never)).toThrow(/scoped by/);
    expect(() => scopeKey(protocol, { year: 2026, legalEntityId: 'x', extra: 1 } as never)).toThrow(/scoped by/);
  });

  it('refuse a declaration that cannot number anything', () => {
    expect(() => defineNumberSeries({ code: 'Protocol', format: '{seq}' })).toThrow(/<module>.<series>/);
    expect(() => defineNumberSeries({ code: 'a.b', format: 'P-1' })).toThrow(/\{seq\}/);
    expect(() => defineNumberSeries({ code: 'a.b', format: '{year}-{seq}' })).toThrow(/\{year\}/);
    expect(() => defineNumberSeries({ code: 'a.b', scope: ['year', 'year'], format: '{seq}' })).toThrow(/repeated/);
  });
});
