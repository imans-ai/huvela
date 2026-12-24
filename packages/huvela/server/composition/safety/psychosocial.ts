/**
 * Composition registration of operation group `psychosocial` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { releasedThemes } from '../../areas/climate';
import { programmeStats } from '../../areas/goals';
import { psychosocial } from '../../areas/safety';
import { registerCatalogKind } from '../../kernel/catalog';
import { Id } from '../../kernel/ids';

export function register(): void {
  registerCatalogKind(psychosocial.factorCatalog);
  psychosocial.registerEvidenceCheck('climate_theme', async (ctx, { id, key }) => {
    const release = await releasedThemes(ctx, { roundId: id });
    return release.cells.some(cell => Object.hasOwn(cell.themes, key) && cell.themes[key] != null);
  });
  psychosocial.registerEvidenceCheck('goal_statistics', async (ctx, { id, key }) => {
    const unit = Id.schema.safeParse(key);
    if (key !== 'total' && !unit.success) return false;
    const cell = await programmeStats(ctx, { cycleId: id, ...(unit.success ? { unitId: unit.data } : {}) });
    return cell.state !== 'suppressed';
  });
}
