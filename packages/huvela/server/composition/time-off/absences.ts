/**
 * Composition registration of operation group `absences` of the `time-off` area: its subject kind
 * and capabilities; the `time-off.treatment` and `time-off.collisions` implementations of the `br`
 * and `generic` packs; and what time off gives the people area: the absence overlay behind
 * `people.status().away` and the rule of the Person Record's "Time off" tab; and the reactions to a
 * termination and to its undoing. Run at boot by `server/composition/time-off.ts`, in the group
 * order.
 */
import { registerAbsenceOverlay, registerRecordTabRule } from '../../areas/people/ports';
import { absenceOverlay, registerTerminationEffects, registerTimeOffAbsences, timeOffRecordTab } from '../../areas/time-off';
import { registerPortImplementation } from '../../kernel/country';
import { brAbsenceCollisions, brAbsenceTreatment } from '../../packs/br/time-off';
import { genericAbsenceCollisions, genericAbsenceTreatment } from '../../packs/generic/time-off';
import { register as registerHandoffs } from './handoffs';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerTimeOffAbsences();
  registerPortImplementation(genericAbsenceTreatment, brAbsenceTreatment, genericAbsenceCollisions, brAbsenceCollisions);
  registerAbsenceOverlay(absenceOverlay);
  registerRecordTabRule(timeOffRecordTab);
  registerTerminationEffects();
  registerHandoffs();
  registerAnalytics();
}
