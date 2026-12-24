/**
 * Composition registration of the `assessments` area (ADR 0133): its subject kinds and
 * capabilities, its three Involvement Rules (the recipient of a Result Share; the professional of a
 * supervised Application, over its result and over the Application), the `br` and `generic`
 * implementations of the `assessments.applicationRules` port, and the people area's management
 * change, after which a share to "my manager" whose recipient is no longer the manager ends (the
 * read checks today's manager anyway). Run once at boot by the composition root, in a fixed order.
 */
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_USE, endChangedManagerShares, professionalApplicationMembers, professionalResultMembers, registerAssessments, shareMembers,
} from '../areas/assessments';
import { registerInvolvementRule } from '../kernel/access';
import { managementChanged } from '../kernel/approvals';
import { registerPortImplementation } from '../kernel/country';
import { subscribe } from '../kernel/outbox';
import { brApplicationRules } from '../packs/br/assessments';
import { genericApplicationRules } from '../packs/generic/assessments';

export function register(): void {
  registerAssessments();
  // A result's only readers besides its Person (ADR 0133): no Grant reaches one.
  registerInvolvementRule({
    id: 'assessments.result_share',
    subjectKind: 'assessment_result',
    roles: { recipient: ['performance'] },
    capabilities: [ASSESSMENTS_USE],
    members: shareMembers,
  });
  registerInvolvementRule({
    id: 'assessments.result_professional',
    subjectKind: 'assessment_result',
    roles: { professional: ['performance'] },
    capabilities: [ASSESSMENTS_APPLY],
    members: professionalResultMembers,
  });
  registerInvolvementRule({
    id: 'assessments.application_professional',
    subjectKind: 'assessment_application',
    roles: { professional: ['directory'] },
    capabilities: [ASSESSMENTS_APPLY],
    members: professionalApplicationMembers,
  });
  registerPortImplementation(brApplicationRules, genericApplicationRules);
  subscribe(managementChanged, {
    name: 'assessments.endManagerShares',
    handle: async (ctx) => {
      await endChangedManagerShares(ctx);
    },
  });
}
