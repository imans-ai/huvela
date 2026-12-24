import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { capabilityOn, checkCoverages } from './capability';

const day = (text: string) => LocalDate.parse(text);

describe('the capability of a port on a date', () => {
  const coverages = checkCoverages('example.port', 'xx', [
    { level: 'partial', from: day('2025-01-01'), until: day('2025-12-31'), notes: ['huvela.example.notes.first_year'] },
    { level: 'supported', from: day('2026-01-01'), until: null, notes: [] },
  ]);

  it('is the level the pack registered for the period holding the date, with its notes and dates', () => {
    expect(capabilityOn(coverages, day('2025-07-01'))).toEqual({
      level: 'partial', notes: ['huvela.example.notes.first_year'], from: '2025-01-01', until: '2025-12-31',
    });
    expect(capabilityOn(coverages, day('2030-01-01'))).toEqual({ level: 'supported', notes: [], from: '2026-01-01', until: null });
  });

  it('is unsupported outside every registered period, and for a port nobody implements', () => {
    expect(capabilityOn(coverages, day('2024-12-31'))).toEqual({ level: 'unsupported', notes: [], from: null, until: null });
    expect(capabilityOn([], day('2026-01-01'))).toEqual({ level: 'unsupported', notes: [], from: null, until: null });
  });

  it('refuses two periods of one pack and port that overlap, and a period that ends before it starts', () => {
    expect(() => checkCoverages('example.port', 'xx', [
      { level: 'supported', from: null, until: null, notes: [] },
      { level: 'partial', from: day('2026-01-01'), until: null, notes: [] },
    ])).toThrow(/example\.port.*xx.*overlap/);
    expect(() => checkCoverages('example.port', 'xx', [
      { level: 'supported', from: day('2026-01-01'), until: day('2025-01-01'), notes: [] },
    ])).toThrow(/ends before/);
  });
});
