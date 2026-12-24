/**
 * The Notice Screen's rotation helpers (`app/areas/intranet/screens/rotation.ts`): stepping wraps
 * both ways, and reading the feed again keeps the announcement on screen when it is still there.
 */
import { describe, expect, it } from 'vitest';
import { keepIndex, stepIndex } from '../../app/areas/intranet/screens/rotation';

describe('the Notice Screen rotation', () => {
  it('steps forward and back, wrapping at both ends', () => {
    expect(stepIndex(0, 3)).toBe(1);
    expect(stepIndex(2, 3)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(1, 3, -1)).toBe(0);
    expect(stepIndex(0, 1)).toBe(0);
    expect(stepIndex(4, 0)).toBe(0);
  });

  it('keeps the announcement on screen after a new read, else starts again', () => {
    expect(keepIndex(['a', 'b', 'c'], 'b')).toBe(1);
    expect(keepIndex(['a', 'c'], 'b')).toBe(0);
    expect(keepIndex(['a'], null)).toBe(0);
  });
});
