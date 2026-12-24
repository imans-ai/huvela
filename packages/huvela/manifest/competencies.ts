import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `competencies` area (ADR 0103): reading the library is for everyone,
 * editing it for HR. The rows are one collapsible group in the Talent section: the library, the
 * expected levels by scope (profiles) and the Proficiency Scales.
 *
 * - `huvela.competencies.view`: the library, one Competency with its versions, profile rows and
 *   scales. A person's assessed levels are not behind this Permission: they follow the access
 *   rules of the reads that show them.
 * - `huvela.competencies.manage`: edit Competencies, publish scales and save profile rows.
 * - `huvela.competencies.assess` (ADR 0120): record a direct assessment of a knowledge or skill
 *   competency. It reaches only one's current reports, or the relationships a Grant covers, and
 *   never oneself, so every Role suggests it.
 *
 * For me › My competencies and My team › Team competencies are rows of those sections; the matrix
 * also fits a tab of performance's My team › Growth when that page is built.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development', team: 'huvela-team-development' },
  permissions: [
    { code: 'huvela.competencies.view', labelKey: 'huvela.competencies.permissions.view', group: 'competencies' },
    { code: 'huvela.competencies.manage', labelKey: 'huvela.competencies.permissions.manage', group: 'competencies' },
    { code: 'huvela.competencies.assess', labelKey: 'huvela.competencies.permissions.assess', group: 'competencies' },
  ],
  suggestedRoles: {
    owner: ['huvela.competencies.view', 'huvela.competencies.manage', 'huvela.competencies.assess'],
    admin: ['huvela.competencies.view', 'huvela.competencies.manage', 'huvela.competencies.assess'],
    editor: ['huvela.competencies.view', 'huvela.competencies.manage', 'huvela.competencies.assess'],
    viewer: ['huvela.competencies.view', 'huvela.competencies.assess'],
  },
  navItems: [
    { section: 'me', order: 145, id: 'huvela-me-competencies', labelKey: 'huvela.competencies.nav.my_competencies', to: '/huvela/me/competencies', icon: 'i-lucide-puzzle', permission: 'huvela.self.use' },
    { section: 'team', order: 105, id: 'huvela-team-competencies', labelKey: 'huvela.competencies.nav.team_competencies', to: '/huvela/team/competencies', icon: 'i-lucide-grid-3x3', permission: 'huvela.team.use' },
    {
      section: 'talent',
      order: 50,
      id: 'huvela-competencies',
      labelKey: 'huvela.competencies.nav.competencies',
      icon: 'i-lucide-puzzle',
      permission: 'huvela.competencies.view',
      children: [
        { id: 'huvela-competencies-library', labelKey: 'huvela.competencies.nav.library', to: '/huvela/competencies', icon: 'i-lucide-library', permission: 'huvela.competencies.view' },
        { id: 'huvela-competencies-profiles', labelKey: 'huvela.competencies.nav.profiles', to: '/huvela/competencies/profiles', icon: 'i-lucide-target', permission: 'huvela.competencies.view' },
        { id: 'huvela-competencies-scales', labelKey: 'huvela.competencies.nav.scales', to: '/huvela/competencies/scales', icon: 'i-lucide-ruler', permission: 'huvela.competencies.view' },
      ],
    },
  ],
});
