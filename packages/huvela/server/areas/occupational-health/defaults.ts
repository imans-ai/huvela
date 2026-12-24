/**
 * Reference defaults of the `occupational-health` area: the items of every operation group's part,
 * in group order, or `null` while no group has any. Read by the composition root. A group with no
 * such part is not listed.
 */
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { defaults as exams } from './exams/defaults';
import { defaults as custody } from './custody/defaults';

/** Each group's part is a module's `defaults.ts` in shape; its item keys start with the group's name. */
const parts: readonly (ModuleDefaults | null)[] = [
  exams,
  custody,
];

const items = parts.flatMap(part => part?.items ?? []);

export const defaults: ModuleDefaults | null = items.length > 0 ? defineDefaults(items) : null;
