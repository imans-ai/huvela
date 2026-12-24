/**
 * Operation group `requirements/completeness` of the `people` area, client side, re-exported by the
 * area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the completeness section of the Employment tab (what blocks the confirmation of
 *   the relationship shown), the people list's worklist "incomplete records" and, through the team
 *   badge slot, a count of findings per report on "My team".
 * - In the completeness section, HR records and lifts Requirement Exemptions through
 *   `ExemptionForm`.
 * - `CompletenessList` (findings of any purpose, embeddable), `useCompleteness(personId, purpose?)`
 *   (`null` for the viewer's own record), `useTeamCompleteness` and `TeamCompletenessBadge`
 *   (counts only).
 */
import { registerEmploymentSection, registerPeopleWorklist } from '../../frames';
import { registerTeamBadge } from '../../management';
import CompletenessSection from './CompletenessSection.vue';
import TeamCompletenessBadge from './TeamCompletenessBadge.vue';
import { COMPLETENESS_SECTION, INCOMPLETE_RECORDS, TEAM_BADGE } from './types';

const KEY = 'huvela.people.requirements_completeness';

registerEmploymentSection({ id: COMPLETENESS_SECTION, labelKey: `${KEY}.section.title`, order: 90, component: CompletenessSection });
registerPeopleWorklist({ id: INCOMPLETE_RECORDS, labelKey: `${KEY}.list.worklist`, order: 40 });
registerTeamBadge({ id: TEAM_BADGE, order: 10, component: TeamCompletenessBadge });

export { default as CompletenessList } from './CompletenessList.vue';
export { CompletenessSection, TeamCompletenessBadge };
export { useCompleteness, useExemptRequirement, useLiftExemption, useTeamCompleteness } from './queries';
export type { ExemptPayload } from './queries';
export { FINDING_COLORS, INCOMPLETE_RECORDS, isExemptable } from './types';
export type { Finding as CompletenessFinding, Exemption as RequirementExemption, FindingStatus, PersonCompleteness, RelationshipCompleteness, TeamFlag } from './types';
