/**
 * Composition registration of the `intranet` area: runs every operation group's registration
 * (`./intranet/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerIntranetMerge } from '../areas/intranet';
import { register as spaces } from './intranet/spaces';
import { register as publications } from './intranet/publications';
import { register as announcements } from './intranet/announcements';
import { register as feed } from './intranet/feed';
import { register as events } from './intranet/events';
import { register as library } from './intranet/library';
import { register as interactions } from './intranet/interactions';
import { register as moderation } from './intranet/moderation';
import { register as screens } from './intranet/screens';

const parts = [
  spaces,
  publications,
  announcements,
  feed,
  events,
  library,
  interactions,
  moderation,
  screens,
] as const;

export function register(): void {
  registerIntranetMerge();
  for (const part of parts) part();
}
