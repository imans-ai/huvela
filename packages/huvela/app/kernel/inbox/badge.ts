/**
 * The Inbox's count on its navigation row. The Manifest is the same for every session, so the
 * count is set in the browser: the plugin `app/plugins/huvela-inbox-badge.client.ts` reads
 * `GET /api/huvela/ui/inbox/count` once the page has hydrated, after a navigation (at most every
 * `BADGE_REFRESH_MS`) and whenever a screen says the Inbox changed, and writes it on the row in
 * the app config the App Shell's sidebar reads. Pure: no Nuxt, no Vue runtime.
 */

/** The Inbox's row in the Manifest (`manifest/inbox.ts`). */
export const INBOX_NAV_ITEM = 'huvela-inbox';

/** The shortest time between two reads of the count after navigations. */
export const BADGE_REFRESH_MS = 30_000;

interface NavItemLike {
  id: string;
  badge?: string | number;
  children?: NavItemLike[];
}

interface ManifestLike {
  nav?: readonly { items: NavItemLike[] }[];
}

function findItem(items: readonly NavItemLike[], id: string): NavItemLike | null {
  for (const item of items) {
    if (item.id === id) return item;
    const child = item.children ? findItem(item.children, id) : null;
    if (child) return child;
  }
  return null;
}

/** Sets (or, with `undefined`, removes) the badge of a nav row; says whether the row was found. */
export function setNavBadge(manifests: readonly ManifestLike[], itemId: string, badge: string | undefined): boolean {
  for (const manifest of manifests) {
    for (const section of manifest.nav ?? []) {
      const item = findItem(section.items, itemId);
      if (!item) continue;
      if (badge === undefined) delete item.badge;
      else item.badge = badge;
      return true;
    }
  }
  return false;
}

const listeners = new Set<() => void>();

/** Called when something in the Inbox may have changed (an item was acted on). */
export function inboxChanged(): void {
  for (const listener of listeners) listener();
}

/** Listens for `inboxChanged`; returns the way to stop. */
export function onInboxChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
