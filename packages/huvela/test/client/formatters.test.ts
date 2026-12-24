import { describe, expect, it } from 'vitest';
import { formatDuration, formatMoney, formatRate } from '../../app/kernel/quantities/format';
import { formatInstant, formatLocalDate, formatLocalTime } from '../../app/kernel/time/format';

/**
 * The client formatters (ADR 0013), outside Nuxt: pure functions of a wire value and a locale.
 * Assertions look for the digits and separators that matter, not the exact spacing ICU uses.
 */
const digits = (text: string) => text.replace(/\D/g, '');

describe('formatMoney', () => {
  it('uses the locale\'s separators and the currency\'s minor unit', () => {
    expect(formatMoney({ amount: '1234.5', currency: 'BRL' }, 'pt-BR')).toMatch(/R\$\s?1\.234,50/);
    expect(formatMoney({ amount: '1234.5', currency: 'BRL' }, 'en-US')).toContain('1,234.50');
    expect(formatMoney({ amount: '1235', currency: 'JPY' }, 'en-US')).toContain('1,235');
    expect(digits(formatMoney({ amount: '1235', currency: 'JPY' }, 'en-US'))).toBe('1235');
    expect(formatMoney({ amount: '12.5', currency: 'KWD' }, 'en-US')).toContain('12.500');
  });

  it('never rounds or drifts an exact amount', () => {
    expect(formatMoney({ amount: '17.5025', currency: 'BRL' }, 'pt-BR')).toContain('17,5025');
    expect(formatMoney({ amount: '90071992547409.93', currency: 'BRL' }, 'en-US')).toContain('90,071,992,547,409.93');
    expect(formatMoney({ amount: '-0.07', currency: 'EUR' }, 'es-ES')).toContain('0,07');
  });

  it('refuses a value that is not a decimal string', () => {
    expect(() => formatMoney({ amount: '1,5', currency: 'BRL' }, 'pt-BR')).toThrow(RangeError);
  });
});

describe('formatRate', () => {
  it('shows a fraction as a percentage with all its places', () => {
    expect(formatRate('0.075', 'en-US')).toBe('7.5%');
    expect(formatRate('0.5', 'pt-BR')).toMatch(/^50\s?%$/);
    expect(formatRate('0.123456', 'en-US')).toBe('12.3456%');
  });
});

describe('formatDuration', () => {
  it('shows hours, minutes and seconds, leaving out zero parts', () => {
    const night = formatDuration(3150, 'en-US');
    expect(night).toContain('52');
    expect(night).toContain('30');
    expect(night).not.toMatch(/hr/);
    expect(formatDuration(7 * 3600, 'pt-BR')).toMatch(/^7\s?h$/);
    expect(formatDuration(0, 'en-US')).toContain('0');
    expect(formatDuration(-90, 'en-US').startsWith('-')).toBe(true);
    expect(() => formatDuration(1.5, 'en-US')).toThrow(RangeError);
  });
});

describe('formatLocalDate', () => {
  it('keeps the calendar day whatever the viewer\'s zone', () => {
    expect(formatLocalDate('2024-02-29', 'en-US')).toBe('Feb 29, 2024');
    expect(formatLocalDate('2026-01-01', 'pt-BR', { dateStyle: 'short' })).toBe('01/01/2026');
  });
});

describe('formatInstant', () => {
  it('shows an instant in the zone it is given', () => {
    expect(formatInstant('2026-11-15T02:00:00.000Z', 'pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short' })).toMatch(/14\/11\/2026.*22:00/);
    expect(formatInstant('2026-11-15T02:00:00.000Z', 'pt-BR', { timeZone: 'Europe/Lisbon', dateStyle: 'short' })).toMatch(/15\/11\/2026.*02:00/);
  });
});

describe('formatLocalTime', () => {
  it('shows a wall-clock time without a zone', () => {
    expect(formatLocalTime('22:00:00', 'pt-BR')).toBe('22:00');
    expect(formatLocalTime('22:00:00', 'en-US')).toMatch(/10:00\sPM/);
  });
});
