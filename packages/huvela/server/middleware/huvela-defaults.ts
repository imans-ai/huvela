import { getHostContext, getMachineCredential } from '@imans/app-kit/server';
import { defineEventHandler } from 'h3';
import { loggable } from '../kernel/errors';
import { createContext } from '../kernel/http';
import { ensureDefaults } from '../kernel/seeding';

/**
 * Inserts the reference defaults an Organization lacks before its first Huvela API request is
 * served, in every environment. `ensureDefaults` remembers which Organizations are current, so
 * later requests cost nothing. Runs after the Host's `00.host-context` middleware.
 */
export default defineEventHandler(async (event) => {
  if (!event.path.startsWith('/api/huvela/')) return;
  let host: ReturnType<typeof getHostContext>;
  try {
    host = getHostContext(event);
  }
  catch {
    return; // No session: the Host has already answered, or the route needs none.
  }
  const ctx = createContext({ host, machine: getMachineCredential(event) });
  try {
    await ensureDefaults(ctx);
  }
  catch (error) {
    // The request still runs; the next one tries again.
    console.error(`[huvela] Reference defaults could not be inserted into Organization ${ctx.organization.id}`, loggable(error));
  }
});
