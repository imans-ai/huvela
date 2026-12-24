/**
 * Composition registration of operation group `types` of the `time-off` area: the subject kind and
 * Catalog Kind of Absence Types, and the implementations of the `time-off.types` port of the `br`
 * pack (with its Statutory Dataset of Absence Types) and of the `generic` pack. Run at boot by
 * `server/composition/time-off.ts`, in the group order.
 */
import { registerTimeOffTypes } from '../../areas/time-off';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { brAbsenceTypes, brAbsenceTypesDataset } from '../../packs/br/time-off';
import { genericAbsenceTypes } from '../../packs/generic/time-off';

export function register(): void {
  registerTimeOffTypes();
  registerPortImplementation(genericAbsenceTypes);
  registerPortImplementation(brAbsenceTypes);
  registerDataset(brAbsenceTypesDataset);
}
