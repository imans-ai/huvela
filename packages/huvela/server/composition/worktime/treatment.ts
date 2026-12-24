/**
 * Composition registration of operation group `treatment` of the `worktime` area: subject kinds,
 * the justification-reason Catalog, the `worktime.treatment` and `worktime.declared_time` Request
 * Types, notification types and capability rules, and what the calculation reads from treatment
 * (the `results` group's treatment source and finding contributor). Run at boot by
 * `server/composition/worktime.ts`.
 */
import { contestFindings, registerFindingContributor, registerTreatment, registerTreatmentSource, treatmentEffectsSource } from '../../areas/worktime';

export function register(): void {
  registerTreatment();
  registerTreatmentSource(treatmentEffectsSource);
  registerFindingContributor(contestFindings);
}
