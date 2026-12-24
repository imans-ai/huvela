import { moduleDefaults } from '../composition';
import { registerDefaults } from '../kernel/seeding';

/** Registers every module's reference defaults, in boot order, for `ensureDefaults`. */
export default defineNitroPlugin(() => {
  for (const entry of moduleDefaults) registerDefaults(entry.module, entry.defaults);
});
