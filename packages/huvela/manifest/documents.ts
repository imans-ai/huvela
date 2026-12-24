import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `documents` kernel module: reading Documents about others and managing
 * them (storing, issuing, rejecting, requesting) are separate Permissions; a person's own Documents
 * and requests, under For me, use `huvela.self.use`. Document Templates and Policy Documents are
 * Organization settings (owner only), and the For me page of what waits for the person's
 * Acceptance; accepting uses `huvela.self.use`.
 */
export const fragment = defineManifestFragment({
  navGroupBySection: { me: 'huvela-me-personal', settings: 'huvela-settings-documents' },
  permissions: [
    { code: 'huvela.documents.view', labelKey: 'huvela.documents.permissions.view', group: 'documents' },
    { code: 'huvela.documents.manage', labelKey: 'huvela.documents.permissions.manage', group: 'documents' },
    { code: 'huvela.templates.manage', labelKey: 'huvela.acceptance.permissions.templates', group: 'documents' },
    { code: 'huvela.policies.publish', labelKey: 'huvela.acceptance.permissions.policies', group: 'documents' },
  ],
  suggestedRoles: {
    owner: ['huvela.documents.view', 'huvela.documents.manage', 'huvela.templates.manage', 'huvela.policies.publish'],
    editor: ['huvela.documents.view', 'huvela.documents.manage'],
  },
  navItems: [
    {
      section: 'me',
      order: 40,
      id: 'huvela-documents-mine',
      labelKey: 'huvela.documents.nav.mine',
      to: '/huvela/me/documents',
      icon: 'i-lucide-folder-open',
      permission: 'huvela.self.use',
    },
    {
      section: 'me',
      order: 50,
      id: 'huvela-acceptances-mine',
      labelKey: 'huvela.acceptance.nav.mine',
      to: '/huvela/me/policies',
      icon: 'i-lucide-signature',
      permission: 'huvela.self.use',
    },
    {
      section: 'settings',
      order: 60,
      id: 'huvela-document-policies',
      labelKey: 'huvela.acceptance.nav.policies',
      to: '/huvela/settings/document-policies',
      icon: 'i-lucide-scroll-text',
      permission: 'huvela.policies.publish',
    },
    {
      section: 'settings',
      order: 62,
      id: 'huvela-document-templates',
      labelKey: 'huvela.acceptance.nav.templates',
      to: '/huvela/settings/document-templates',
      icon: 'i-lucide-file-code',
      permission: 'huvela.templates.manage',
    },
  ],
});
