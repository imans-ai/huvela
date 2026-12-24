import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `questionnaire` kernel module. Answering is self-service
 * (`huvela.self.use`), and areas publish Questionnaires and read results under their own
 * Permissions. The module's own two Permissions guard the Organization minimum of anonymous
 * collections: raising it, and lowering it, which belongs to the privacy officer and is kept out of
 * the administrator's suggested Role. Its row in For me lists the viewer's Questionnaires waiting
 * for an answer.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-workplace' },
  permissions: [
    { code: 'huvela.questionnaire.configure', labelKey: 'huvela.questionnaire.permissions.configure', group: 'questionnaire' },
    { code: 'huvela.questionnaire.minimum_lower', labelKey: 'huvela.questionnaire.permissions.minimum_lower', group: 'questionnaire' },
  ],
  suggestedRoles: {
    owner: ['huvela.questionnaire.configure', 'huvela.questionnaire.minimum_lower'],
    admin: ['huvela.questionnaire.configure'],
  },
  navItems: [
    {
      section: 'me',
      order: 50,
      id: 'huvela-me-questionnaires',
      labelKey: 'huvela.questionnaire.nav.mine',
      to: '/huvela/me/questionnaires',
      icon: 'i-lucide-clipboard-list',
      permission: 'huvela.self.use',
    },
  ],
});
