/**
 * The single Host activity source of Huvela: what the App Shell's bell shows, through the Host's
 * `/api/host/notifications`. Owned by this module; other modules reach the bell by emitting
 * Notifications, never by registering a source of their own (the App Kit keeps one per app).
 *
 * The Host asks with the request; the source builds the request context from the Host session, so
 * the items are the signed-in user's only. The Host keeps its own read marks; the bell lists only
 * what is unread in Huvela, and each item opens the Notification in Huvela, which marks it read.
 */
import type { H3Event } from 'h3';
import { type AppActivitySource, getHostContext, getMachineCredential, registerAppActivity } from '@imans/app-kit/server';
import { type Context, createContext } from '../http';
import { activityFeed } from './read';

/** The full list, for the slideover's "View all". */
export const NOTIFICATIONS_PAGE = '/huvela/me/notifications';

/** The activity source over the contexts `contextOf` builds (the Host session's, or a test's). */
export function activitySource(contextOf: (event: H3Event) => Context): AppActivitySource {
  return {
    viewAllTo: NOTIFICATIONS_PAGE,
    load: request => activityFeed(contextOf(request.event), { limit: request.limit }),
  };
}

/** Registers Huvela's activity source with the Host; called once from the composition file. */
export function registerActivitySource(): () => void {
  return registerAppActivity('huvela', activitySource(event => createContext({ host: getHostContext(event), machine: getMachineCredential(event) })));
}
