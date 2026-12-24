/**
 * Composition registration of the `time-off` area: runs every operation group's registration
 * (`./time-off/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as types } from './time-off/types';
import { register as absences } from './time-off/absences';
import { register as entitlements } from './time-off/entitlements';
import { register as requests } from './time-off/requests';
import { register as programming } from './time-off/programming';
import { register as leaves } from './time-off/leaves';
import { register as formalities } from './time-off/formalities';

const parts = [
  types,
  absences,
  entitlements,
  requests,
  programming,
  leaves,
  formalities,
] as const;

export function register(): void {
  for (const part of parts) part();
}
