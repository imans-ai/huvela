/**
 * Reference defaults of the `journeys` area: the items of every operation group's part, in group
 * order, or `null` while no group has any. Read by the composition root. A group with no such part
 * is not listed.
 */
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { defaults as engine } from './engine/defaults';
import { defaults as hiring } from './hiring/defaults';
import { defaults as onboarding } from './onboarding/defaults';
import { defaults as offboarding } from './offboarding/defaults';
import { defaults as alumni } from './alumni/defaults';

/** Each group's part is a module's `defaults.ts` in shape; its item keys start with the group's name. */
const parts: readonly (ModuleDefaults | null)[] = [
  engine,
  hiring,
  onboarding,
  offboarding,
  alumni,
];

const items = parts.flatMap(part => part?.items ?? []);

export const defaults: ModuleDefaults | null = items.length > 0 ? defineDefaults(items) : null;
