/**
 * Composition registration of operation group `adaptation` of the `occupational-health` area: wires
 * its registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/occupational-health.ts`, in the group order.
 */
import { registerJourneyAction, registerProtectionSource } from '../../areas/journeys/ports';
import { adaptationJourneyActions, fitnessForReturn, measureKind, onAbsenceChange, onProtectedCondition, planKind, restrictionKind, returnKind, reviewKind, rosterConstraints, unfitAtTermination } from '../../areas/occupational-health';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, protectionFactChanged } from '../../areas/time-off';
import { registerFitnessForReturn } from '../../areas/time-off/ports';
import { registerRosterConstraintSource } from '../../areas/worktime';
import { registerCapability } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { brAdaptationRules } from '../../packs/br/occupational-health';

export function register(): void {
  for (const kind of [restrictionKind, planKind, measureKind, reviewKind, returnKind]) subjectKinds.register(kind, 'occupational-health');
  registerCapability('huvela.occupational_health.adaptation_manage', { owner: 'occupational-health', self: 'none', manager: 'none' });
  registerPortImplementation(brAdaptationRules);
  registerFitnessForReturn(fitnessForReturn);
  registerRosterConstraintSource(rosterConstraints);
  registerProtectionSource(unfitAtTermination);
  for (const action of adaptationJourneyActions) registerJourneyAction(action);
  for (const event of [absenceRecorded, absenceChanged, absenceCorrected, absenceCancelled]) {
    subscribe(event, { name: 'occupational-health.expectedReturn', handle: (ctx, { data }) => onAbsenceChange(ctx, data) });
  }
  subscribe(protectionFactChanged, { name: 'occupational-health.protectedCondition', handle: (ctx, { data }) => onProtectedCondition(ctx, data) });
}
