/**
 * Composition registration of operation group `openings` of the `recruiting` area: its subject kind
 * and capabilities, the hiring team as the Involvement Rule `recruiting.hiring_team` (ADR 0174),
 * the `recruiting.selectionRules` implementations of the `br` and `generic` packs, and the
 * `recruiting.competencies` port answered by the competency library. Run at boot by
 * `server/composition/recruiting.ts`, in the group order.
 */
import { catalogue } from '../../areas/competencies';
import { PARTICIPATE, hiringTeamMembers, openingKind, registerOpenings } from '../../areas/recruiting';
import { registerCompetencies } from '../../areas/recruiting/ports';
import { registerInvolvementRule } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { brSelectionRules } from '../../packs/br/recruiting';
import { genericSelectionRules } from '../../packs/generic/recruiting';

/** The label of a competency: its Brazilian Portuguese name, else the first one it has. */
const labelOf = (name: Readonly<Record<string, string>>): string => name['pt-br'] ?? Object.values(name)[0] ?? '';

export function register(): void {
  registerOpenings();
  // The team reads its Openings (`HIRING_TEAM_RULE`); a role carries the directory only (who else is on it).
  registerInvolvementRule({
    id: 'recruiting.hiring_team',
    subjectKind: openingKind,
    roles: { recruiter: ['directory'], hiring_manager: ['directory'], interviewer: ['directory'] },
    capabilities: [PARTICIPATE],
    members: hiringTeamMembers,
  });
  registerPortImplementation(brSelectionRules, genericSelectionRules);
  registerCompetencies({
    async list(ctx) {
      return (await catalogue(ctx, {})).map(entry => ({ id: entry.id, label: labelOf(entry.name), version: String(entry.versionNumber) }));
    },
  });
}
