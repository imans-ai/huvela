/**
 * Composition registration of the `inbox` kernel module: its Home card, its own acknowledgement
 * source with the subject kind of its rows, and how its Person ids move on a merge. It registers no
 * Notification type and no activity source (the notifications module owns Huvela's single one).
 * Areas register their Inbox sources from their own composition files. Run once at boot by the
 * composition root.
 */
import { registerInbox } from '../kernel/inbox';

export function register(): void {
  registerInbox();
}
