import { describe, expect, it } from 'vitest';
import { brEquityReporting } from '../../../server/packs/br/compensation/equity-reporting';
import { LocalDate } from '../../../server/kernel/time';

describe('Brazilian equity reporting (Lei 14.611; MTE FAQ)', () => {
  const port = () => brEquityReporting.implementation;

  it('uses the December reference and the extended publication deadline for the fifth report', () => {
    expect(port().calendar(LocalDate.parse('2026-03-15'))).toMatchObject({
      status: 'found',
      content: { referenceOn: '2025-12-31', questionnaireDueOn: '2026-02-28', publicationDueOn: '2026-04-06' },
      pin: { version: '2026-h1' },
    });
    expect(port().calendar(LocalDate.parse('2027-03-15'))).toMatchObject({ status: 'stale_dataset' });
  });

  it('excludes intermittent and casual employment and distinguishes the Legal Entity watch', () => {
    const reportable = { kind: 'employee', workerCategory: '101' };
    const workforce = [
      ...Array.from({ length: 98 }, () => ({ ...reportable, establishment: 'plant' })),
      ...Array.from({ length: 4 }, () => ({ ...reportable, workerCategory: '111', establishment: 'plant' })),
      { ...reportable, workerCategory: '201', establishment: 'plant' },
      { ...reportable, establishment: 'office' },
      { ...reportable, establishment: 'office' },
    ];
    expect(port().eligibility('plant', workforce)).toEqual({ state: 'not_required', counted: 98, entityWatch: true });
    expect(port().eligibility('plant', [...workforce, reportable, reportable].map(row => ({ establishment: 'plant', ...row }))))
      .toMatchObject({ state: 'required', entityWatch: false });
    expect(port().eligibility('plant', [...workforce, ...Array.from({ length: 2 }, () => ({ ...reportable, workerCategory: null, establishment: 'plant' }))]))
      .toMatchObject({ state: 'needs_review' });
  });
});
