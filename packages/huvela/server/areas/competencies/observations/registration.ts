/**
 * What operation group `observations` registers at boot, called from its composition file: the
 * subject kinds of its records, the reach of `huvela.competencies.assess` (the reporting line writes
 * a direct assessment with the class `performance`; no self rule: never about oneself), and the
 * notification to the assessed person.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { STANDING_CAPABILITY } from '../kinds';
import { ASSESS_CAPABILITY, competencyObservationKind, competencyReferencePersonKind, competencyTagMappingKind, directAssessmentType } from './kinds';

export function registerObservations(): void {
  for (const kind of [competencyObservationKind, competencyReferencePersonKind, competencyTagMappingKind]) subjectKinds.register(kind, 'competencies');
  registerCapability(ASSESS_CAPABILITY, {
    owner: 'competencies',
    self: 'none',
    manager: 'write',
    release: { manager: ['performance'] },
    needs: { read: STANDING_CAPABILITY, dataClasses: ['performance'] },
  });
  registerNotificationType(directAssessmentType);
}
