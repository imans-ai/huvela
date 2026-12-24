/**
 * The Brazil Country Pack's implementation of the `safety.programmes` port.
 */
import { programmesPack, type ServiceRequirement } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

// NR-4 Annex II, Portaria MTP 2.318/2022. Positive entries are full time, negative part time.
// Centralisation and exceptional sector provisions require a separate specialist determination.
const bands = [49, 100, 250, 500, 1000, 2000, 3500, 5000];
const roles = ['safety_technician', 'safety_engineer', 'occupational_nursing_technician', 'occupational_nurse', 'occupational_physician'];
const table: Record<number, readonly (readonly number[])[]> = {
  1: [[0, 0, 0, 0, 1, 1, 1, 2], [0, 0, 0, 0, 0, 0, -1, 1], [0, 0, 0, 0, 0, 0, 1, 1], [0, 0, 0, 0, 0, 0, 0, -1], [0, 0, 0, 0, 0, -1, -1, 1]],
  2: [[0, 0, 0, 0, 1, 1, 2, 5], [0, 0, 0, 0, 0, -1, 1, 1], [0, 0, 0, 0, 0, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, -1, 1, 1]],
  3: [[0, 0, 1, 2, 3, 4, 6, 8], [0, 0, 0, 0, -1, 1, 1, 2], [0, 0, 0, 0, 0, 1, 1, 1], [0, 0, 0, 0, 0, 0, 1, 1], [0, 0, 0, 0, -1, 1, 1, 2]],
  4: [[0, 1, 2, 3, 4, 5, 8, 10], [0, 0, -1, -1, 1, 1, 2, 3], [0, 0, 0, 0, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 1, 1], [0, 0, -1, -1, 1, 1, 2, 3]],
};
const supplements: Record<number, readonly number[]> = { 1: [1, -1, 1, 0, -1], 2: [1, -1, 1, 0, 1], 3: [3, 1, 1, 0, 1], 4: [3, 1, 1, 0, 1] };

export function specialisedServiceSizing(grade: number, headcount: number): ServiceRequirement[] | null {
  const rows = table[grade];
  if (!rows || !Number.isSafeInteger(headcount) || headcount < 0) return null;
  const band = headcount > 5000 ? bands.length - 1 : bands.findIndex(upper => headcount <= upper);
  const increments = Math.floor(Math.max(0, headcount - 5000 + 1999) / 4000);
  return roles.flatMap((specialty, index) => {
    const base = rows[index]?.[band] ?? 0;
    const extra = (supplements[grade]?.[index] ?? 0) * increments;
    return [base, extra].filter(Boolean).map(count => ({ specialty, positions: Math.abs(count), weeklyHours: count < 0 ? 15 : index === 0 || index === 2 ? 44 : 30 }));
  });
}

export const brSafetyProgrammes = implementPort(br, programmesPack, {
  version: 'nr4-2318-2022', sizing: specialisedServiceSizing, harassmentDuty: true,
  metric: { key: 'br-recorded-lost-time', multiplier: 1000000, consequences: ['lost_time', 'permanent', 'fatal'], commuting: false, thirdParties: false, deaths: true },
});
