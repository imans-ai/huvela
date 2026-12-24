/**
 * The calendar's closed lists: the day kinds core code names and the scopes a holiday comes from.
 * Re-exported by `../ports.ts`, which is what a Country Pack reads.
 */

/** The purposes a business day is counted for. Every pack defines all of them. */
export const DAY_KINDS = ['labour', 'banking'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

/** Where a holiday comes from: the country, a subdivision (a state), a municipality, the employer. */
export const HOLIDAY_SCOPES = ['national', 'subdivision', 'municipal', 'employer'] as const;
export type HolidayScope = (typeof HOLIDAY_SCOPES)[number];
