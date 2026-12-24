/**
 * Composition registration of operation group `quota` of the `occupational-health` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/occupational-health.ts`, in the group order.
 */
import { authorizeQuotaReport, concludedQuotaAssessment, quotaAssessmentKind } from '../../areas/occupational-health';
import { registerQuotaAssessmentSource } from '../../areas/people/ports';
import { registerCapability } from '../../kernel/access';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(quotaAssessmentKind, 'occupational-health');
  registerCapability('huvela.occupational_health.quota_assess', { owner: 'occupational-health', self: 'none', manager: 'none' });
  registerSubjectAuthorizer(quotaAssessmentKind, authorizeQuotaReport, { perDocument: true });
  registerQuotaAssessmentSource(concludedQuotaAssessment);
}
