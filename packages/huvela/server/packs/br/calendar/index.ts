/**
 * The `br` Country Pack's calendar datasets, registered from the calendar module's composition
 * file: what a business day is per purpose, and the national and state holidays.
 */
import { brDayKinds } from './day-kinds';
import { brHolidays } from './holidays';

export { brDayKinds, brHolidays };

export const brCalendarDatasets = [brDayKinds, brHolidays];
