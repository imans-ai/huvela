import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `import` kernel module (ADR 0018): preparing an Import Run (upload,
 * mapping, validation, preview) and committing it are separate Permissions. Its page sits in the
 * People section, after the people pages. Declared complete.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.import.prepare', labelKey: 'huvela.import.permissions.prepare', group: 'import' },
    { code: 'huvela.import.commit', labelKey: 'huvela.import.permissions.commit', group: 'import' },
  ],
  suggestedRoles: {
    owner: ['huvela.import.prepare', 'huvela.import.commit'],
    admin: ['huvela.import.prepare', 'huvela.import.commit'],
    editor: ['huvela.import.prepare'],
  },
  navItems: [
    { section: 'people', order: 70, id: 'huvela-people-imports', labelKey: 'huvela.import.nav.imports', to: '/huvela/people/imports', icon: 'i-lucide-file-up', permission: 'huvela.import.prepare' },
  ],
});
