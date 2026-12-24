import { describe, expect, it } from 'vitest';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { type PreviewState, previewToken } from '../../../server/areas/time-off/absences/preview';

const state: PreviewState = {
  action: 'change',
  relationshipId: 'rel-1' as Id,
  absence: { id: 'abs-1' as Id, version: 2 },
  segmentIds: ['seg-b' as Id, 'seg-a' as Id],
  touched: { from: LocalDate.parse('2026-10-01'), to: LocalDate.parse('2026-10-11') },
};

describe('the preview token', () => {
  it('is the same for the same state, whatever the order of the segments', () => {
    expect(previewToken(state)).toBe(previewToken({ ...state, segmentIds: ['seg-a' as Id, 'seg-b' as Id] }));
    expect(previewToken(state)).toMatch(/^[0-9a-f]{32}$/);
  });

  it('changes when anything the write depends on moved', () => {
    const token = previewToken(state);
    expect(previewToken({ ...state, absence: { id: 'abs-1' as Id, version: 3 } })).not.toBe(token);
    expect(previewToken({ ...state, segmentIds: ['seg-a' as Id] })).not.toBe(token);
    expect(previewToken({ ...state, touched: { ...state.touched, to: null } })).not.toBe(token);
    expect(previewToken({ ...state, action: 'correct' })).not.toBe(token);
    expect(previewToken({ ...state, relationshipId: 'rel-2' as Id })).not.toBe(token);
  });
});
