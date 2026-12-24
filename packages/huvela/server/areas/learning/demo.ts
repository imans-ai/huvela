/**
 * The `learning` area's share of the shared demo story: one part per operation group plus the Brazil
 * pack's part, run in the fixed order below; a `null` part does nothing. The area's dependencies on
 * other modules' seeds are declared here once, for every part. Read by `server/demo/seeds.ts`. A
 * group with no such part is not listed.
 */
import type { DemoSeed } from '../../demo';
import { demo as catalogue } from './catalogue/demo';
import { demo as delivery } from './delivery/demo';
import { demo as records } from './records/demo';
import { demo as certifications } from './certifications/demo';
import { demo as compliance } from './compliance/demo';
import { demo as paths } from './paths/demo';
import { demo as mentoring } from './mentoring/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order in which the parts load. */
const parts: readonly (DemoPart | null)[] = [
  catalogue,
  delivery,
  records,
  certifications,
  compliance,
  paths,
  mentoring,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'catalog', 'documents', 'approvals', 'access', 'audience', 'custom-fields', 'import', 'org', 'people'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
