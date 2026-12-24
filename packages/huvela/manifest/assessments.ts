import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.assessments.use'] as const;
const ADMINISTRATORS = ['huvela.assessments.manage'] as const;
const OWNER_ONLY = ['huvela.assessments.apply'] as const;

/**
 * Manifest fragment of the `assessments` area: the Permissions and navigation. The professional's
 * worklist is a row of its own, because `huvela.assessments.apply` works only with a Grant of the
 * assessment professional profile and does not come with `huvela.assessments.manage`. The
 * administrator's profile never carries `.apply`, and no Permission reads another person's result
 * (ADR 0133).
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-development' },
  permissions: [
    { code: 'huvela.assessments.use', labelKey: 'huvela.assessments.permissions.use', group: 'assessments' },
    { code: 'huvela.assessments.manage', labelKey: 'huvela.assessments.permissions.manage', group: 'assessments' },
    { code: 'huvela.assessments.apply', labelKey: 'huvela.assessments.permissions.apply', group: 'assessments' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...ADMINISTRATORS, ...OWNER_ONLY],
    admin: [...EVERYONE, ...ADMINISTRATORS],
    editor: [...EVERYONE],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'me', order: 270, id: 'huvela-me-assessments', labelKey: 'huvela.assessments.nav.my_assessments', to: '/huvela/me/assessments', icon: 'i-lucide-compass', permission: 'huvela.assessments.use' },
    {
      section: 'talent',
      order: 70,
      id: 'huvela-assessments',
      labelKey: 'huvela.assessments.nav.group',
      icon: 'i-lucide-compass',
      permission: 'huvela.assessments.manage',
      children: [
        { id: 'huvela-assessments-instruments', labelKey: 'huvela.assessments.nav.instruments', to: '/huvela/assessments/instruments', icon: 'i-lucide-compass', permission: 'huvela.assessments.manage' },
        { id: 'huvela-assessments-campaigns', labelKey: 'huvela.assessments.nav.campaigns', to: '/huvela/assessments/campaigns', icon: 'i-lucide-send', permission: 'huvela.assessments.manage' },
      ],
    },
    { section: 'talent', order: 72, id: 'huvela-assessments-professional', labelKey: 'huvela.assessments.nav.professional', to: '/huvela/assessments/professional', icon: 'i-lucide-clipboard-check', permission: 'huvela.assessments.apply' },
  ],
});
