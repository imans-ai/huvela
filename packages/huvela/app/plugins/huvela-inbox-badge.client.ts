/**
 * Keeps the Inbox's navigation badge current in the browser (`app/kernel/inbox/badge.ts` explains
 * why it is not in the Manifest). A session that may not read the Inbox, or a failed read, leaves
 * the row without a count. The count is first written once the page has hydrated.
 */
import { BADGE_REFRESH_MS, INBOX_NAV_ITEM, type InboxBadge, badgeText, onInboxChanged, setNavBadge } from '../kernel/inbox';
import { useScreensFetch } from '../kernel/screens';

export default defineNuxtPlugin({
  name: 'huvela-inbox-badge',
  setup() {
    const appConfig = useAppConfig();
    const router = useRouter();
    const fetcher = useScreensFetch();
    let readAt = 0;
    let reading = false;

    async function refresh(force: boolean): Promise<void> {
      if (reading || (!force && Date.now() - readAt < BADGE_REFRESH_MS)) return;
      reading = true;
      let badge: string | undefined;
      try {
        const counts = await fetcher('/api/huvela/ui/inbox/count') as InboxBadge;
        badge = badgeText(counts.total);
      }
      catch {
        badge = undefined;
      }
      finally {
        readAt = Date.now();
        reading = false;
      }
      try {
        setNavBadge(appConfig.imansApps ?? [], INBOX_NAV_ITEM, badge);
      }
      catch {
        // The manifest cannot be changed in this Host: the row shows no count.
      }
    }

    // After hydration has finished (layouts and pages are async components that hydrate after
    // `app:mounted`): a count written earlier changes the sidebar under the server's markup and
    // Vue reports a hydration mismatch on every first load.
    onNuxtReady(() => {
      void refresh(true);
      router.afterEach(() => {
        void refresh(false);
      });
      onInboxChanged(() => {
        void refresh(true);
      });
    });
  },
});
