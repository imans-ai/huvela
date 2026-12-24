/**
 * Composition registration of operation group `bank` of the `worktime` area: subject kinds, the
 * manual-entry Request Type, notification types, the lot-expiring due work, the capability rule of
 * `huvela.hour_bank.adjust`, and the overtime destination the calculation reads (the plan's feeds).
 * Run at boot by `server/composition/worktime.ts`.
 */
import { bankAtClosing, bankDestinations, bankSheetWatches, registerBank, registerClosingBank, registerOvertimeDestination, registerSheetWatches } from '../../areas/worktime';

export function register(): void {
  registerBank();
  registerOvertimeDestination(bankDestinations);
  registerClosingBank(bankAtClosing);
  registerSheetWatches(bankSheetWatches);
}
