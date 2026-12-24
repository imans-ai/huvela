import { compose } from '../composition';
import { registerPersonaPermissionCeiling } from '../kernel/access';

/** Runs every module's composition registration once, when the server boots (ADR 0010). */
export default defineNitroPlugin(() => {
  registerPersonaPermissionCeiling(useRuntimeConfig().huvelaDemoSuggestedRoles ?? {});
  compose();
});
