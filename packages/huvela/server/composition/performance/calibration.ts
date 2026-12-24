/**
 * Composition registration of operation group `calibration` of the `performance` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/performance.ts`, in the group order.
 */
import { CALIBRATION_RULE, PERFORMANCE_CALIBRATE, PERFORMANCE_PARTICIPATE, calibrationFinished, calibrationKind, calibrationMembers, potentialScaleKind, reviewKind, talentMatrixKind } from '../../areas/performance';
import { registerCapability, registerInvolvementRule } from '../../kernel/access';
import { subjectKinds } from '../../kernel/ids';
import { registerNotificationType } from '../../kernel/notifications';

export function register(): void {
  for (const kind of [calibrationKind, potentialScaleKind, talentMatrixKind]) subjectKinds.register(kind, 'performance');
  registerCapability(PERFORMANCE_CALIBRATE, { owner: 'performance', self: 'none', manager: 'none' });
  registerInvolvementRule({ id: CALIBRATION_RULE, subjectKind: reviewKind, roles: { calibration_participant: ['performance', 'employment', 'talent'] },
    capabilities: [PERFORMANCE_PARTICIPATE], members: calibrationMembers });
  registerNotificationType(calibrationFinished);
}
