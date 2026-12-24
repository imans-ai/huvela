import { expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { validityOf } from './validity';

const d = LocalDate.parse;

it('anchors validity on the oldest reused date, clamping to the end of February', () => {
  expect(validityOf({ kind: 'duration', months: 13 }, d('2025-06-12'), [d('2025-03-01'), d('2025-01-31')])).toEqual({
    anchor: '2025-01-31', until: '2026-02-28',
  });
});
