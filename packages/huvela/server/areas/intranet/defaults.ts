/**
 * Reference defaults of the `intranet` area: the items of every operation group's part, in group
 * order, or `null` while no group has any. Read by the composition root. A group with no such part
 * is not listed.
 */
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { defaults as spaces } from './spaces/defaults';
import { defaults as publications } from './publications/defaults';
import { defaults as events } from './events/defaults';
import { defaults as library } from './library/defaults';
import { defaults as moderation } from './moderation/defaults';

/** Each group's part is a module's `defaults.ts` in shape; its item keys start with the group's name. */
const parts: readonly (ModuleDefaults | null)[] = [
  spaces,
  publications,
  events,
  library,
  moderation,
];

const items = parts.flatMap(part => part?.items ?? []);

export const defaults: ModuleDefaults | null = items.length > 0 ? defineDefaults(items) : null;
