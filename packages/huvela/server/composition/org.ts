/**
 * Composition registration of the `org` area: runs every operation group's registration
 * (`./org/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as structure } from './org/structure';
import { register as positions } from './org/positions';
import { register as importSheets } from './org/import-sheets';

const parts = [
  structure,
  positions,
  importSheets,
] as const;

export function register(): void {
  for (const part of parts) part();
}
