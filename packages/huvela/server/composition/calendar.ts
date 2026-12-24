/**
 * Composition registration of the `calendar` kernel module: the subject kind of an Organization day
 * and the calendar datasets of the `br` and `generic` packs (day kinds; Brazil's national and state
 * holidays). Run once at boot by the composition root, after the country module registered the packs.
 */
import { registerCalendar } from '../kernel/calendar';
import { registerDataset } from '../kernel/country';
import { brCalendarDatasets } from '../packs/br/calendar';
import { genericCalendarDatasets } from '../packs/generic/calendar';

export function register(): void {
  registerCalendar();
  registerDataset(...brCalendarDatasets, ...genericCalendarDatasets);
}
