/**
 * Composition registration of operation group `development` of the `performance` area: its subject
 * kinds, notification types, Inbox source and placement reactions (`registerDevelopment`), the
 * Involvement Rule `performance.development_mentor` (a named mentor reads the actions they own and
 * the objective each serves), and the Person Record tab "Development" in the `people` area's
 * registry. `learning`'s action kinds and `career`'s "target Job" register through
 * `performance/ports.ts` from their own composition files (the wave's closing step). Run at boot by
 * `server/composition/performance.ts`, in the group order, after `reviews` registered
 * `huvela.performance.participate`.
 */
import {
  DEVELOPMENT_MENTOR_CLASSES, DEVELOPMENT_MENTOR_RULE, PERFORMANCE_PARTICIPATE, developmentMentorMembers, developmentTab, registerDevelopment,
} from '../../areas/performance';
import { registerRecordTabRule } from '../../areas/people/ports';
import { registerInvolvementRule } from '../../kernel/access';

export function register(): void {
  registerDevelopment();
  registerInvolvementRule({
    id: DEVELOPMENT_MENTOR_RULE,
    subjectKind: 'performance_development_action',
    roles: { mentor: [...DEVELOPMENT_MENTOR_CLASSES] },
    capabilities: [PERFORMANCE_PARTICIPATE],
    members: developmentMentorMembers,
  });
  registerRecordTabRule(developmentTab);
}
