import { expect, it } from 'vitest';
import { newId } from '../../../../kernel/ids';
import { programmeCell } from './statistics';

it('uses eligible relationships for adoption, due goal slots for updates, and suppresses a complementary unit', () => {
  const unitId = newId();
  const other = newId();
  const members = Array.from({ length: 5 }, (_, i) => ({ unitId, hasPlan: i < 2, due: i === 0 ? 3 : 0, updated: i === 0 ? 2 : 0, stale: 0 }));
  expect(programmeCell(members, unitId)).toEqual({ state: 'released', adoption: { numerator: 2, denominator: 5 }, updates: { numerator: 2, denominator: 3 }, stale: 0 });
  const combined = [...members, { unitId: other, hasPlan: true, due: 0, updated: 0, stale: 0 }];
  expect(programmeCell(combined, other)).toEqual({ state: 'suppressed' });
  expect(programmeCell(combined, unitId)).toEqual({ state: 'suppressed' });
  expect(programmeCell(combined, undefined)).toMatchObject({ state: 'released', adoption: { numerator: 3, denominator: 6 } });
});
