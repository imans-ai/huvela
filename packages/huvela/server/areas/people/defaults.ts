/**
 * Reference defaults of the `people` area: the items of every operation group's part, in group
 * order, or `null` while no group has any. Read by the composition root. A group with no such part
 * is not listed.
 */
import { type ModuleDefaults, defineDefaults } from '../../kernel/seeding';
import { defaults as relationshipsCore } from './relationships/core/defaults';
import { defaults as relationshipsChains } from './relationships/chains/defaults';
import { defaults as movementsEngine } from './movements/engine/defaults';
import { defaults as requirementsDocuments } from './requirements/documents/defaults';

/** Each group's part is a module's `defaults.ts` in shape; its item keys start with the group's name. */
const parts: readonly (ModuleDefaults | null)[] = [
  relationshipsCore,
  relationshipsChains,
  movementsEngine,
  requirementsDocuments,
];

const items = parts.flatMap(part => part?.items ?? []);

export const defaults: ModuleDefaults | null = items.length > 0 ? defineDefaults(items) : null;
