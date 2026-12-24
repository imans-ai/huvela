/**
 * The pure rules of the country client entry: capability flags for one country, how a period and a
 * level are shown.
 */
import { describe, expect, it } from 'vitest';
import { capabilityFlags, levelColor, periodCopy } from '../../app/kernel/country/capabilities';

describe('capability flags', () => {
  const flags = capabilityFlags({
    on: '2026-11-14',
    country: 'PT',
    pack: { code: 'generic', labelKey: 'huvela.country.packs.generic', release: '2026.11.0' },
    capabilities: [
      { port: 'country.identifiers', labelKey: 'x', statutory: false, level: 'partial', notes: ['huvela.country.notes.generic_identifiers'], from: null, until: null },
    ],
  });

  it('give each listed port its level and notes, and unsupported for any other', () => {
    expect(flags.pack).toBe('generic');
    expect(flags.level('country.identifiers')).toBe('partial');
    expect(flags.notes('country.identifiers')).toEqual(['huvela.country.notes.generic_identifiers']);
    expect(flags.level('payroll.grossToNet')).toBe('unsupported');
    expect(flags.notes('payroll.grossToNet')).toEqual([]);
  });
});

describe('showing a capability', () => {
  it('says the period it holds for', () => {
    expect(periodCopy({ from: null, until: null })).toEqual({ key: 'always', params: {} });
    expect(periodCopy({ from: '2026-01-01', until: null })).toEqual({ key: 'from', params: { from: '2026-01-01' } });
    expect(periodCopy({ from: null, until: '2026-12-31' })).toEqual({ key: 'until', params: { until: '2026-12-31' } });
    expect(periodCopy({ from: '2026-01-01', until: '2026-12-31' })).toEqual({ key: 'between', params: { from: '2026-01-01', until: '2026-12-31' } });
  });

  it('colours the level with a semantic lane', () => {
    expect([levelColor('supported'), levelColor('partial'), levelColor('unsupported')]).toEqual(['success', 'warning', 'neutral']);
  });
});
