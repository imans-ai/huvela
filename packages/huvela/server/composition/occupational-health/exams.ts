/**
 * Composition registration of operation group `exams` of the `occupational-health` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/occupational-health.ts`, in the group order.
 */
import { registerJourneyAction, serveAdmissionExam } from '../../areas/journeys/ports';
import { admissionExamPort, authorizeExamDocument, examJourneyActions, examKind } from '../../areas/occupational-health';
import { registerCapability } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { subjectKinds } from '../../kernel/ids';
import { brExamRules } from '../../packs/br/occupational-health';
import { register as registerAnalytics } from './analytics';

export function register(): void {
  registerAnalytics();
  subjectKinds.register(examKind, 'occupational-health');
  registerPortImplementation(brExamRules);
  registerSubjectAuthorizer(examKind, authorizeExamDocument, { perDocument: true });
  for (const action of examJourneyActions) registerJourneyAction(action);
  serveAdmissionExam(admissionExamPort);
  registerCapability('huvela.occupational_health.view', { owner: 'occupational-health', self: 'none', manager: 'none' });
  for (const capability of ['huvela.occupational_health.exams_manage', 'huvela.occupational_health.determine', 'huvela.occupational_health.override'] as const) {
    registerCapability(capability, { owner: 'occupational-health', self: 'none', manager: 'none', needs: { read: 'huvela.occupational_health.view' } });
  }
}
