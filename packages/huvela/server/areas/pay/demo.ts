/**
 * The `pay` area's share of the shared demo story: one part per operation group plus the Brazil
 * pack's part, run in the fixed order below; a `null` part does nothing. The area's dependencies on
 * other modules' seeds are declared here once, for every part. Read by `server/demo/seeds.ts`. A
 * group with no such part is not listed.
 */
import type { DemoSeed } from '../../demo';
import { demo as base } from './base/demo';
import { demo as elements } from './elements/demo';
import { demo as recurring } from './recurring/demo';
import { demo as authorisations } from './authorisations/demo';
import { demo as accounts } from './accounts/demo';
import { demo as tax } from './tax/demo';
import { demo as employer } from './employer/demo';
import { demo as adjustments } from './adjustments/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order of the parts, written once. */
const parts: readonly (DemoPart | null)[] = [
  base,
  elements,
  recurring,
  authorisations,
  accounts,
  tax,
  employer,
  adjustments,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'rules', 'catalog', 'documents', 'approvals', 'access', 'import', 'org', 'people'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
