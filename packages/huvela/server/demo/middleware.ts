/**
 * Loads the demo story on the first signed-in Huvela API request in development or a demo installation.
 * It runs after the Host's `00.host-context` middleware, which attaches the session.
 */
import { getHostContext, getMachineCredential } from '@imans/app-kit/server';
import { defineEventHandler } from 'h3';
import { ensureDefaultPersona } from '../kernel/access';
import { createContext, demoEnabled } from '../kernel/http';
import { providePeoplePort } from '../kernel/people-port';
import { castPeoplePort } from './cast-people-port';
import { ensureDemoLoaded } from './runner';

/**
 * The people port of the demo load only. Requests are served by the people area's adapter,
 * registered in every environment; the load still runs with the cast, because kernel seeds that run
 * before the people area's own seed resolve people (approvers, recipients) that the area's tables
 * do not hold yet. The story's ids are the same in both, so what those seeds wrote points at the
 * relationships the people seed then creates.
 */
const loadProvisions = [providePeoplePort(castPeoplePort)];

export default defineEventHandler(async (event) => {
  if (!demoEnabled() || !event.path.startsWith('/api/huvela/') || getMachineCredential(event)) return;
  let host: ReturnType<typeof getHostContext>;
  try {
    host = getHostContext(event);
  }
  catch {
    return; // No session: the Host has already answered, or the route needs none.
  }
  const loaded = await ensureDemoLoaded(createContext({ host, provide: loadProvisions }));
  if (loaded && loaded.status !== 'holds_data') await ensureDefaultPersona(createContext({ host }));
});
