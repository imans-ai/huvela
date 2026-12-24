import { defineManifestFragment } from './fragment';

const ADMINISTRATORS = ['huvela.audiences.use'] as const;

/**
 * Manifest fragment of the `audience` kernel module: its Permission. The module has no page: its
 * picker is used inside other modules' pages.
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.audiences.use', labelKey: 'huvela.audience.permissions.use', group: 'audience' },
  ],
  suggestedRoles: {
    owner: [...ADMINISTRATORS],
    admin: [...ADMINISTRATORS],
  },
});
