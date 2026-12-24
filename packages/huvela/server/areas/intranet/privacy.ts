/**
 * Processing Registry declarations of the `intranet` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as spaces } from './spaces/privacy';
import { privacy as publications } from './publications/privacy';
import { privacy as announcements } from './announcements/privacy';
import { privacy as events } from './events/privacy';
import { privacy as library } from './library/privacy';
import { privacy as interactions } from './interactions/privacy';
import { privacy as moderation } from './moderation/privacy';

export const privacy = [
  ...spaces,
  ...publications,
  ...announcements,
  ...events,
  ...library,
  ...interactions,
  ...moderation,
] as const;
