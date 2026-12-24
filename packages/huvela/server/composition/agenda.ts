/**
 * Composition registration of the `agenda` kernel module: its subject kinds, the capability its
 * reads run under, its Notification types, the handler of the daily digest, the Home card, and the
 * `br` pack's statutory calendar (its dataset with the country module, and the non-authoritative
 * source over it). Run once at boot by the composition root. Areas register their own Agenda Sources
 * from their own composition files.
 */
import { registerAgenda } from '../kernel/agenda';
import { registerDataset } from '../kernel/country';
import { brStatutoryCalendar } from '../packs/br/agenda';

export function register(): void {
  registerDataset(brStatutoryCalendar);
  registerAgenda({ statutoryCalendars: [brStatutoryCalendar] });
}
