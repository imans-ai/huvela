/**
 * Reference defaults of the `compensation` area: the items of every operation group's part, in group
 * order, or `null` while no group has any. Read by the composition root. A group with no such part
 * is not listed.
 */
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { defaults as structures } from './structures/defaults';
import { defaults as reviews } from './reviews/defaults';
import { defaults as variable } from './variable/defaults';
import { defaults as rewards } from './rewards/defaults';
import { defaults as equity } from './equity/defaults';
import { defaults as cost } from './cost/defaults';

/** Each group's part is a module's `defaults.ts` in shape; its item keys start with the group's name. */
const parts: readonly (ModuleDefaults | null)[] = [
  structures,
  reviews,
  variable,
  rewards,
  equity,
  cost,
];

const items = parts.flatMap(part => part?.items ?? []);

export const defaults: ModuleDefaults | null = items.length > 0 ? defineDefaults(items) : null;
