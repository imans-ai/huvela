import { defineManifestFragment } from './fragment';

/**
 * Manifest fragment of the `inbox` kernel module (ADR 0007): the Inbox row, second in `home` after
 * Home. No Permission of its own: the Inbox is everyone's, under `huvela.self.use`. The row's count
 * is set in the browser by the Inbox's client plugin, since the Manifest is the same for every
 * session.
 */
export const fragment = defineManifestFragment({
  navItems: [
    {
      section: 'home',
      order: 10,
      id: 'huvela-inbox',
      labelKey: 'huvela.inbox.nav.inbox',
      to: '/huvela/inbox',
      icon: 'i-lucide-inbox',
      permission: 'huvela.self.use',
    },
  ],
});
