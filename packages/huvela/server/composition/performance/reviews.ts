/**
 * Composition registration of operation group `reviews` of the `performance` area, which also
 * registers the spine the `templates` and `cycles` groups share: subject kinds and capabilities
 * (`registerPerformanceSpine`), the Involvement Rule `performance.reviewing_manager` (ADR 0104:
 * the Reviewing Manager reads the reviews they conduct while the role lasts), the Request Type
 * `performance.conclusion` and the documents subject authorizer of `performance_review` (a Result
 * Document is read under the review's rules). Run at boot by `server/composition/performance.ts`,
 * in the group order.
 */
import {
  PERFORMANCE_PARTICIPATE, REVIEWING_MANAGER_CLASSES, REVIEWING_MANAGER_RULE, conclusionRequestType, registerPerformanceSpine, reviewDocumentAuthorizer,
  contestEvidenceAuthorizer, contestEvidenceKind, contestRequestType, raterMembers, registerRaterWork, reviewingManagerMembers,
} from '../../areas/performance';
import { registerInvolvementRule } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { register as registerAnalytics } from './analytics';
import { registerReviewRecognition } from '../../areas/performance/ports';
import { receivedBy } from '../../areas/recognition';

export function register(): void {
  registerPerformanceSpine();
  registerReviewRecognition(async (ctx, input) => (await receivedBy(ctx, input)).items.map(({ id, givenAt, author, message }) => ({ id, givenAt, author: author.name, excerpt: message })));
  registerRaterWork();
  registerInvolvementRule({
    id: REVIEWING_MANAGER_RULE,
    subjectKind: 'performance_review',
    roles: { reviewing_manager: [...REVIEWING_MANAGER_CLASSES] },
    capabilities: [PERFORMANCE_PARTICIPATE],
    members: reviewingManagerMembers,
  });
  registerRequestType(conclusionRequestType);
  registerRequestType(contestRequestType);
  registerInvolvementRule({
    id: 'performance.rater', subjectKind: 'performance_rater', roles: { rater: ['performance'] },
    capabilities: [PERFORMANCE_PARTICIPATE], members: raterMembers,
  });
  registerSubjectAuthorizer('performance_review', reviewDocumentAuthorizer);
  registerSubjectAuthorizer(contestEvidenceKind, contestEvidenceAuthorizer);
  registerAnalytics();
}
